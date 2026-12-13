-- TEST ONLY (throwaway databases). SP-ACT-001 R2.2 to R2.4 (20270121000000):
-- Splitpost-managed sample creators, their guards, provisioning and the
-- publishing queue. One transaction, rolled back at the end.
--
-- Proves:
--   * provisioning (owner only): refusals (actor, reason, topic, unconfirmed,
--     a pilot member, a taken username, a second creator for one topic); the
--     registry row, profile, bio, sign-in disabled (banned_until), recorded;
--     no membership, registration, age attestation or policy acceptance;
--     registration capacity untouched; a rerun refreshes;
--   * guards: a sample account cannot be a member or the official account,
--     cannot follow, Clique, support, view, open, read, watch, like, comment,
--     repost, save, share, refer, register or invite, and earns no points
--     (an award to it is not written);
--   * a genuine member follows, Cliques, reads and likes a sample creator as
--     anyone else and earns exactly what liking a genuine creator earns; the
--     app learns sample creators from app_sample_creators (members only);
--   * the queue: created paused; loading checks accounts, text, ids and
--     spacing (4 hours per creator, 3 minutes between creators), all or
--     nothing; due rows publish once with the legacy topic and creator labels;
--     a rerun or a reset row never makes a second post (request id); a
--     reused request id is refused; retries after 2 then 10 minutes, failed
--     after 3 attempts until requeued; permanent refusals are not retried; a
--     log row per attempt; global and per-creator pause and resume; cancel,
--     replace and requeue (unpublished or failed only); retired creators
--     neither publish nor show, while genuine members keep their follows and
--     points; the status view and the daily shortfall; every control is
--     recorded; nothing is reachable by members.
--
-- People (00000000-0000-4000-8000-5a3c0000xxxx):
--   G 0001 genuine member (reader)   C 0002 genuine creator   M 0003 a member (refused as a sample)
--   S 0011 sample (food)             T 0012 sample (money)    K 0013 sample (career, never posts)
--   U 0014 unconfirmed account       D 0015 second food account (refused)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-5a3c0000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
-- The error text of a statement (as the owner), or null.
create function pg_temp.err(q text) returns text language plpgsql as $$
begin
  execute q;
  return null;
exception when others then
  return sqlerrm;
end $$;
create function pg_temp.refused(what text, q text, pattern text) returns void language plpgsql as $$
declare e text := pg_temp.err(q);
begin
  if e is null or e !~ pattern then
    raise exception 'FAIL: % (expected "%", got %)', what, pattern, coalesce('"' || e || '"', 'success');
  end if;
end $$;
-- A query as a member: its jsonb answer, or the error text.
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute sql into r;
  exception when others then
    r := pg_catalog.to_jsonb('ERROR: ' || sqlerrm);
  end;
  reset role;
  return coalesce(r, 'null'::jsonb);
end $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;

-- Supabase Auth's sign-in column (the test stub has none), so the disable is visible here.
alter table auth.users add column if not exists banned_until timestamptz;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'sample-' || n || '@example.test', case when n = '0014' then null else now() end, '{}'
from unnest(array['0001', '0002', '0003', '0011', '0012', '0013', '0014', '0015']) n;
reset role;
update public.profiles p set username = 'sct_' || right(p.id::text, 4), display_name = 'Sample test ' || right(p.id::text, 4)
where p.id in (pg_temp.u('0001'), pg_temp.u('0002'), pg_temp.u('0003'));
select count(ops.grant_member_access(pg_temp.u(n), 'fan', 'sample-test')) from unnest(array['0001', '0002', '0003']) n;

-- A taxonomy shaped like tx-0.2: subjects with a legacy slug (food, money) and one without (career), a purpose.
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "sct-test-1", "source": {},
  "nodes": [
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.money", "kind": "interest", "label": "Money & business", "legacy_slug": "money"},
    {"id": "int.career", "kind": "interest", "label": "Career", "status": "proposed"},
    {"id": "pur.educate", "kind": "purpose", "label": "Educate"}
  ], "mappings": []}$j$, 'test', 'sample creators test taxonomy'), 'test', 'sample creators test taxonomy');

create temp table before_counts as
select (select count(*) from ops.registrations) as registrations,
       (select count(*) from ops.member_access) as members;

-- ---------------------------------------------------------------------------
-- 1. Provisioning.
do $$
begin
  perform pg_temp.refused('an email as the actor', $q$select ops.provision_sample_creator('a@b.c', pg_temp.u('0011'), 'int.food', 'maya_cooks', 'Maya', 'Weeknight cooking.', 'r')$q$, 'label');
  perform pg_temp.refused('no reason', $q$select ops.provision_sample_creator('founder', pg_temp.u('0011'), 'int.food', 'maya_cooks', 'Maya', 'Weeknight cooking.', ' ')$q$, 'reason');
  perform pg_temp.refused('a legacy slug as the topic', $q$select ops.provision_sample_creator('founder', pg_temp.u('0011'), 'food', 'maya_cooks', 'Maya', null, 'r')$q$, 'not a subject id');
  perform pg_temp.refused('a subject outside the taxonomy', $q$select ops.provision_sample_creator('founder', pg_temp.u('0011'), 'int.nope', 'maya_cooks', 'Maya', null, 'r')$q$, 'not a subject id');
  perform pg_temp.refused('an unconfirmed account', $q$select ops.provision_sample_creator('founder', pg_temp.u('0014'), 'int.food', 'unconf_x', 'U', null, 'r')$q$, 'no confirmed account');
  perform pg_temp.refused('a pilot member', $q$select ops.provision_sample_creator('founder', pg_temp.u('0003'), 'int.food', 'member_x', 'M', null, 'r')$q$, 'pilot member');
  perform pg_temp.refused('a taken username', $q$select ops.provision_sample_creator('founder', pg_temp.u('0011'), 'int.food', 'sct_0001', 'Maya', null, 'r')$q$, 'taken');
  perform pg_temp.refused('a bad username', $q$select ops.provision_sample_creator('founder', pg_temp.u('0011'), 'int.food', 'Maya Cooks!', 'Maya', null, 'r')$q$, 'username');
  perform pg_temp.ok(not exists (select 1 from ops.managed_accounts) and not exists (select 1 from ops.sample_actions), 'a refusal records nothing');

  perform ops.provision_sample_creator('founder', pg_temp.u('0011'), 'int.food', 'maya_cooks', 'Maya (sample)', 'Weeknight cooking, simply.', 'SP-ACT-001 food sample creator');
  perform pg_temp.ok((select m.kind = 'sample_creator' and m.topic = 'int.food' and m.created_by = 'founder' and m.retired_at is null and not m.publishing_paused
                      from ops.managed_accounts m where m.user_id = pg_temp.u('0011')), 'the registry row');
  perform pg_temp.ok((select p.username = 'maya_cooks' and p.display_name = 'Maya (sample)' from public.profiles p where p.id = pg_temp.u('0011')), 'the profile');
  perform pg_temp.ok((select d.bio = 'Weeknight cooking, simply.' and d.identity = 'creator' from social.profile_details d where d.user_id = pg_temp.u('0011')), 'the bio');
  perform pg_temp.ok((select u.banned_until = '2999-12-31 00:00:00+00' from auth.users u where u.id = pg_temp.u('0011')), 'sign-in disabled');
  perform pg_temp.ok(not exists (select 1 from ops.member_access a where a.user_id = pg_temp.u('0011'))
                     and not exists (select 1 from ops.registrations r where r.user_id = pg_temp.u('0011'))
                     and not exists (select 1 from ops.age_attestations x where x.user_id = pg_temp.u('0011'))
                     and not exists (select 1 from ops.policy_acceptances x where x.user_id = pg_temp.u('0011')),
                     'no membership, registration, age attestation or policy acceptance is written');
  perform pg_temp.ok((select count(*) = 1 from ops.sample_actions x where x.action = 'provisioned' and x.user_id = pg_temp.u('0011') and x.actor = 'founder'), 'recorded');
  perform ops.provision_sample_creator('founder', pg_temp.u('0011'), 'int.food', 'maya_cooks', 'Maya (sample)', 'Weeknight cooking.', 'bio update');
  perform pg_temp.ok((select count(*) = 1 from ops.managed_accounts) and (select count(*) = 1 from ops.sample_actions x where x.action = 'refreshed')
                     and (select d.bio = 'Weeknight cooking.' from social.profile_details d where d.user_id = pg_temp.u('0011')), 'a rerun refreshes');
  perform pg_temp.refused('a second creator for one topic', $q$select ops.provision_sample_creator('founder', pg_temp.u('0015'), 'int.food', 'other_food', 'Other', null, 'r')$q$, 'managed_accounts_one_per_topic');
  perform ops.provision_sample_creator('founder', pg_temp.u('0012'), 'int.money', 'theo_budgets', 'Theo (sample)', null, 'money sample creator');
  perform ops.provision_sample_creator('founder', pg_temp.u('0013'), 'int.career', 'kai_careers', 'Kai (sample)', null, 'career sample creator');
  perform pg_temp.ok(ops.is_sample(pg_temp.u('0011')) and ops.is_sample(pg_temp.u('0012')) and not ops.is_sample(pg_temp.u('0001')) and not ops.is_sample(null), 'ops.is_sample');
  perform pg_temp.ok((select registrations = (select count(*) from ops.registrations) and members = (select count(*) from ops.member_access) from before_counts),
                     'provisioning consumes no registration capacity and adds no member');
  raise notice 'PASS: sample creators: provisioning refuses bad input, members and duplicates; writes the registry, profile and disabled sign-in only; recorded; no registration capacity used';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Guards: the sample account as the actor.
insert into social.posts (id, author_id, body) values ('00000000-0000-4000-8000-5a3c00a00001', pg_temp.u('0002'), 'A genuine creator post.');
do $$
declare
  s uuid := pg_temp.u('0011');
  g uuid := pg_temp.u('0002');
  p uuid := '00000000-0000-4000-8000-5a3c00a00001';
  t text;
begin
  perform pg_temp.refused('a membership', format('select ops.grant_member_access(%L, %L, %L)', s, 'fan', 'test'), 'sample_account_not_allowed');
  perform pg_temp.refused('the official account', format('insert into social.official_account (user_id, set_up_by) values (%L, %L)', s, 'test'), 'sample_account_not_allowed');
  foreach t in array array[
    format('insert into social.follows (follower_id, creator_id) values (%L, %L)', s, g),
    format('insert into social.follow_events (follower_id, creator_id, action) values (%L, %L, %L)', s, g, 'followed'),
    format('insert into social.clique_members (fan_id, creator_id) values (%L, %L)', s, g),
    format('insert into intent.support_intents (member_id, creator_id, choice) values (%L, %L, %L)', s, g, 'yes'),
    format('insert into social.post_views (viewer_id, post_id) values (%L, %L)', s, p),
    format('insert into social.post_opens (viewer_id, post_id) values (%L, %L)', s, p),
    format('insert into sim.reading_sessions (member_id, post_id) values (%L, %L)', s, p),
    format('insert into sim.reading_qualifications (member_id, post_id, author_id) values (%L, %L, %L)', s, p, g),
    format('insert into sim.video_sessions (member_id, post_id) values (%L, %L)', s, p),
    format('insert into social.likes (user_id, post_id) values (%L, %L)', s, p),
    format('insert into social.comments (author_id, post_id, body) values (%L, %L, %L)', s, p, 'Nice'),
    format('insert into social.reposts (reposter_id, post_id) values (%L, %L)', s, p),
    format('insert into social.saves (member_id, post_id) values (%L, %L)', s, p),
    format('insert into social.shares (member_id, post_id, channel) values (%L, %L, %L)', s, p, 'copy_link'),
    format('insert into ops.registration_links (code, kind, owner_id) values (%L, %L, %L)', 'sct-code-1', 'referral', s),
    format('insert into ops.registrations (user_id, kind) values (%L, %L)', s, 'referral'),
    format('insert into ops.registrations (user_id, kind, referrer_id) values (%L, %L, %L)', pg_temp.u('0015'), 'referral', s),
    format('insert into ops.creator_links (creator_id, code) values (%L, %L)', s, 'sct-creator-1'),
    format('insert into ops.invitations (email, invited_by) values (%L, %L)', 'x@example.test', s),
    format('insert into sim.share_links (member_id, post_id) values (%L, %L)', s, p),
    format('insert into sim.share_opens (token, opener_id) values (gen_random_uuid(), %L)', s)
  ] loop
    perform pg_temp.refused(t, t, 'sample_account_not_allowed');
  end loop;

  -- No consumer points: an award to the sample account is not written, in either ledger.
  perform sim.award(s, 'like', 'like:' || s || ':' || p, g, p);
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
  values (s, 'like', 1, false, 'recognized', 'gam2-v1', 'sct:direct');
  perform pg_temp.ok(not exists (select 1 from sim.points_ledger l where l.member_id = s), 'no legacy points for a sample account');
  perform pg_temp.ok((select count(*) = 1 from pg_trigger where tgname = 'loyalty_ledger_not_sample' and tgrelid = 'sim.loyalty_ledger'::regclass and not tgisinternal),
                     'the loyalty ledger has the same guard');
  -- Retired or not, the guards hold (checked again in section 5).
  raise notice 'PASS: sample creators: a sample account cannot be a member or official, follow, Clique, support, view, read, watch, engage, refer, register or invite, and earns no points';
end $$;

-- ---------------------------------------------------------------------------
-- 3. The queue: loading.
do $$
declare
  n integer;
  rows jsonb := pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object('key', 'food-d01-s1', 'account_topic', 'int.food', 'scheduled_at', now() - interval '5 hours', 'body', 'Sheet-pan chickpeas tonight.', 'topic', 'int.food', 'purpose', 'pur.educate'),
    pg_catalog.jsonb_build_object('key', 'food-d01-s2', 'account_topic', 'int.food', 'scheduled_at', now() - interval '30 minutes', 'body', 'Leftover rice becomes fried rice.', 'topic', null, 'purpose', null),
    pg_catalog.jsonb_build_object('key', 'food-d02-s1', 'account_topic', 'int.food', 'scheduled_at', now() + interval '5 hours', 'body', 'Soup for the week.', 'topic', 'int.food', 'purpose', null),
    pg_catalog.jsonb_build_object('key', 'money-d01-s1', 'account_topic', 'int.money', 'scheduled_at', now() - interval '20 minutes', 'body', 'Tracking groceries for a month.', 'topic', 'int.money', 'purpose', null));
begin
  perform pg_temp.ok((select paused from ops.sample_publishing), 'the queue is created paused');
  perform pg_temp.refused('an unknown creator', format('select ops.sample_queue_add(%L, %L, %L, %L::jsonb, %L)', 'founder', 'seed-1', 'Reviewer',
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'x-1', 'account_topic', 'int.tech', 'scheduled_at', now(), 'body', 'x')), 'r'), 'no active sample creator');
  perform pg_temp.refused('an empty body', format('select ops.sample_queue_add(%L, %L, %L, %L::jsonb, %L)', 'founder', 'seed-1', 'Reviewer',
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'x-1', 'account_topic', 'int.food', 'scheduled_at', now(), 'body', '  ')), 'r'), 'empty or longer');
  perform pg_temp.refused('a body over 2,000 characters', format('select ops.sample_queue_add(%L, %L, %L, %L::jsonb, %L)', 'founder', 'seed-1', 'Reviewer',
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'x-1', 'account_topic', 'int.food', 'scheduled_at', now(), 'body', repeat('a', 2001))), 'r'), 'empty or longer');
  perform pg_temp.refused('an unknown topic', format('select ops.sample_queue_add(%L, %L, %L, %L::jsonb, %L)', 'founder', 'seed-1', 'Reviewer',
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'x-1', 'account_topic', 'int.food', 'scheduled_at', now(), 'body', 'x', 'topic', 'int.nope')), 'r'), 'unknown topic');
  perform pg_temp.refused('an email as approver', format('select ops.sample_queue_add(%L, %L, %L, %L::jsonb, %L)', 'founder', 'seed-1', 'a@b.c', rows, 'r'), 'approved_by');
  n := ops.sample_queue_add('founder', 'seed-1', 'Reviewer', rows, 'first reviewed batch');
  perform pg_temp.ok(n = 4 and (select count(*) = 4 from ops.sample_post_queue where status = 'approved' and attempts = 0 and batch = 'seed-1' and approved_by = 'Reviewer'), 'a batch loads approved rows');
  perform pg_temp.ok((select count(*) = 1 from ops.sample_actions where action = 'batch_loaded' and (detail ->> 'rows')::int = 4), 'the load is recorded');
  -- Spacing against what is queued, all or nothing.
  perform pg_temp.refused('one creator under 4 hours apart', format('select ops.sample_queue_add(%L, %L, %L, %L::jsonb, %L)', 'founder', 'seed-2', 'Reviewer',
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'food-x-1', 'account_topic', 'int.food', 'scheduled_at', now() + interval '20 hours', 'body', 'ok'),
                                 pg_catalog.jsonb_build_object('key', 'food-x-2', 'account_topic', 'int.food', 'scheduled_at', now() - interval '2 hours', 'body', 'too close')), 'r'), 'less than 4 hours');
  perform pg_temp.refused('two creators under 3 minutes apart', format('select ops.sample_queue_add(%L, %L, %L, %L::jsonb, %L)', 'founder', 'seed-2', 'Reviewer',
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'career-x-1', 'account_topic', 'int.career', 'scheduled_at', now() - interval '29 minutes', 'body', 'clash')), 'r'), 'less than 3 minutes');
  perform pg_temp.refused('a content key twice', format('select ops.sample_queue_add(%L, %L, %L, %L::jsonb, %L)', 'founder', 'seed-2', 'Reviewer',
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'food-d01-s1', 'account_topic', 'int.food', 'scheduled_at', now() + interval '30 hours', 'body', 'again')), 'r'), 'content_key');
  perform pg_temp.ok((select count(*) = 4 from ops.sample_post_queue), 'a refused batch loads nothing');
  raise notice 'PASS: sample creators: the queue is created paused; loading checks creators, text, ids, keys and spacing, all or nothing, and is recorded';
end $$;

-- ---------------------------------------------------------------------------
-- 4. The worker.
update ops.feature_switches set enabled = true where feature = 'creator_profiles';
do $$
declare
  s uuid := pg_temp.u('0011');
  t uuid := pg_temp.u('0012');
  v_posts integer;
  v_n integer;
  q1 ops.sample_post_queue;
  r record;
begin
  v_n := ops.publish_due_sample_posts();
  perform pg_temp.ok(v_n = 0 and not exists (select 1 from social.posts where author_id in (s, t)), 'nothing publishes while paused');
  perform ops.sample_queue_resume('founder', 'start the simulation');
  perform pg_temp.ok(ops.publish_due_sample_posts() = 3, 'the three due rows publish');
  select * into q1 from ops.sample_post_queue where content_key = 'food-d01-s1';
  perform pg_temp.ok(q1.status = 'published' and q1.attempts = 1 and q1.post_id is not null and q1.last_error is null, 'the row is marked published');
  perform pg_temp.ok((select p.author_id = s and p.client_request_id = q1.request_id and p.body = 'Sheet-pan chickpeas tonight.' and p.topic = 'food' and p.media_kind is null
                      from social.posts p where p.id = q1.post_id), 'the post: author, request id, text and legacy topic');
  perform pg_temp.ok((select count(*) = 2 from intel.post_labels x where x.post_id = q1.post_id and x.source = 'creator' and x.review_state = 'accepted'
                        and ((x.facet = 'interest' and x.node_id = 'int.food') or (x.facet = 'purpose' and x.node_id = 'pur.educate')))
                     and exists (select 1 from intel.creator_label_events e where e.post_id = q1.post_id and e.subject = 'int.food'), 'the creator labels, as app_set_post_labels writes them');
  perform pg_temp.ok((select p.topic is null from social.posts p join ops.sample_post_queue q on q.post_id = p.id where q.content_key = 'food-d01-s2'), 'no topic, no label');
  perform pg_temp.ok(not exists (select 1 from ops.sample_post_queue where content_key = 'food-d02-s1' and status <> 'approved'), 'a future row waits');
  perform pg_temp.ok((select count(*) = 3 from ops.sample_publish_log where outcome = 'published' and attempt = 1), 'a log row per attempt');

  -- Once only: a rerun, and a row reset by hand, never make a second post.
  v_posts := (select count(*) from social.posts where author_id in (s, t));
  perform pg_temp.ok(ops.publish_due_sample_posts() = 0, 'a rerun publishes nothing');
  update ops.sample_post_queue set status = 'approved', post_id = null where id = q1.id;
  v_n := ops.publish_due_sample_posts();
  perform pg_temp.ok(v_n = 1 and (select post_id = q1.post_id from ops.sample_post_queue where id = q1.id)
                     and (select count(*) from social.posts where author_id in (s, t)) = v_posts, 'a reset row finds its post by request id: no second post');
  perform pg_temp.refused('a reused request id', format('insert into ops.sample_post_queue (user_id, scheduled_at, body, request_id, approved_by) values (%L, now() - interval %L, %L, %L, %L)',
                          s, '1 day', 'dup', q1.request_id, 'Reviewer'), 'sample_post_queue_request_id_key');
  -- The same request id with other text is refused, never published twice.
  update ops.sample_post_queue set status = 'approved', post_id = null, body = 'Changed text' where id = q1.id;
  perform ops.publish_due_sample_posts();
  perform pg_temp.ok((select status = 'failed' and last_error = 'request_reused' and next_attempt_at is null from ops.sample_post_queue where id = q1.id)
                     and (select count(*) from social.posts where author_id in (s, t)) = v_posts, 'a request id with other text is refused, not retried');
  update ops.sample_post_queue set status = 'published', post_id = q1.post_id, body = q1.body, last_error = null where id = q1.id;

  -- Retries: the post rate limit (20 an hour) is a transient refusal.
  insert into ops.sample_post_queue (user_id, scheduled_at, body, approved_by, content_key) values (t, now() - interval '10 hours', 'Budget check-in.', 'Reviewer', 'money-retry');
  insert into social.posts (author_id, body) select t, 'filler ' || i from generate_series(1, 20) i;
  perform ops.publish_due_sample_posts();
  perform pg_temp.ok((select status = 'failed' and attempts = 1 and last_error = 'rate_limited' and next_attempt_at = now() + interval '2 minutes'
                      from ops.sample_post_queue where content_key = 'money-retry'), 'first failure: retried after 2 minutes');
  v_n := ops.publish_due_sample_posts();
  perform pg_temp.ok(v_n = 0 and (select attempts = 1 from ops.sample_post_queue where content_key = 'money-retry'), 'not before its time');
  update ops.sample_post_queue set next_attempt_at = now() - interval '1 second' where content_key = 'money-retry';
  perform ops.publish_due_sample_posts();
  perform pg_temp.ok((select status = 'failed' and attempts = 2 and next_attempt_at = now() + interval '10 minutes' from ops.sample_post_queue where content_key = 'money-retry'), 'second failure: 10 minutes');
  update ops.sample_post_queue set next_attempt_at = now() - interval '1 second' where content_key = 'money-retry';
  perform ops.publish_due_sample_posts();
  perform pg_temp.ok((select status = 'failed' and attempts = 3 and next_attempt_at is null from ops.sample_post_queue where content_key = 'money-retry'), 'third failure: stays failed');
  update ops.sample_post_queue set next_attempt_at = now() - interval '1 second' where content_key = 'money-retry';
  perform ops.publish_due_sample_posts();
  perform pg_temp.ok((select attempts = 3 from ops.sample_post_queue where content_key = 'money-retry')
                     and (select count(*) = 3 from ops.sample_publish_log l join ops.sample_post_queue q on q.id = l.queue_id
                          where q.content_key = 'money-retry' and l.outcome = 'failed' and l.error = 'rate_limited'), 'never a fourth attempt; three log rows');
  perform pg_temp.refused('requeue an approved row', format('select ops.sample_post_requeue(%L, (select id from ops.sample_post_queue where content_key = %L), %L)', 'founder', 'food-d02-s1', 'r'), 'only a failed row');
  perform ops.sample_post_requeue('founder', (select id from ops.sample_post_queue where content_key = 'money-retry'), 'rate limit cleared');
  perform pg_temp.ok((select status = 'approved' and attempts = 0 and last_error is null from ops.sample_post_queue where content_key = 'money-retry'), 'requeued');
  update social.posts set created_at = now() - interval '2 hours' where author_id = t and body like 'filler %';
  v_n := ops.publish_due_sample_posts();
  perform pg_temp.ok(v_n = 1 and (select status = 'published' from ops.sample_post_queue where content_key = 'money-retry'), 'then it publishes');

  -- A permanent refusal (blank text after trimming) is not retried.
  insert into ops.sample_post_queue (user_id, scheduled_at, body, approved_by, content_key) values (s, now() - interval '20 hours', e'  \n ', 'Reviewer', 'food-blank');
  perform ops.publish_due_sample_posts();
  perform pg_temp.ok((select status = 'failed' and attempts = 1 and last_error = 'empty' and next_attempt_at is null from ops.sample_post_queue where content_key = 'food-blank'), 'a permanent refusal is not retried');
  perform pg_temp.ok(not exists (select 1 from ops.sample_publish_log where error is not null and error !~ '^[a-z_0-9]{1,60}$'), 'errors are short codes only');

  -- Cancel and replace: unpublished rows only.
  perform pg_temp.refused('cancel a published row', format('select ops.sample_post_cancel(%L, %s, %L)', 'founder', q1.id, 'r'), 'only an unpublished');
  perform pg_temp.refused('replace a published row', format('select ops.sample_post_replace(%L, %s, %L, %L)', 'founder', q1.id, 'new', 'r'), 'only an unpublished');
  perform ops.sample_post_cancel('founder', (select id from ops.sample_post_queue where content_key = 'food-blank'), 'drafting error');
  perform pg_temp.refused('requeue a cancelled row', format('select ops.sample_post_requeue(%L, (select id from ops.sample_post_queue where content_key = %L), %L)', 'founder', 'food-blank', 'r'), 'only a failed row');
  perform ops.sample_post_replace('founder', (select id from ops.sample_post_queue where content_key = 'food-d02-s1'), '  Lentil soup for the week.  ', 'reviewer correction');
  perform pg_temp.ok((select body = 'Lentil soup for the week.' and status = 'approved' from ops.sample_post_queue where content_key = 'food-d02-s1'), 'replaced, still approved');
  perform pg_temp.ok((select detail = '{"old_length": 18, "new_length": 25}'::jsonb from ops.sample_actions where action = 'post_replaced'), 'the replacement is recorded with lengths, never text');
  update ops.sample_post_queue set scheduled_at = now() - interval '1 minute' where content_key = 'food-d02-s1';

  -- Pause: per creator, then the whole queue.
  insert into ops.sample_post_queue (user_id, scheduled_at, body, approved_by, content_key) values (t, now() - interval '4 minutes', 'Money row.', 'Reviewer', 'money-pause');
  perform ops.sample_creator_pause('founder', s, true, 'hold food');
  v_n := ops.publish_due_sample_posts();
  perform pg_temp.ok(v_n = 1 and (select status = 'approved' from ops.sample_post_queue where content_key = 'food-d02-s1')
                     and (select status = 'published' from ops.sample_post_queue where content_key = 'money-pause'), 'a paused creator waits; others publish');
  perform ops.sample_creator_pause('founder', s, false, 'resume food');
  perform ops.sample_queue_pause('founder', 'hold everything');
  perform pg_temp.ok(ops.publish_due_sample_posts() = 0, 'a paused queue publishes nothing');
  perform ops.sample_queue_resume('founder', 'go again');
  v_n := ops.publish_due_sample_posts();
  perform pg_temp.ok(v_n = 1 and (select p.body = 'Lentil soup for the week.' from social.posts p join ops.sample_post_queue q on q.post_id = p.id
                                                            where q.content_key = 'food-d02-s1'), 'resumed: the replaced text is what publishes');
  perform pg_temp.ok((select count(*) from ops.sample_actions where action in ('queue_paused', 'queue_resumed', 'creator_paused', 'creator_resumed', 'post_cancelled', 'post_replaced', 'post_requeued')) = 8,
                     'every control is recorded');
  raise notice 'PASS: sample creators: due rows publish once with the member rules, topic and labels; request ids prevent a second post; retries 2 then 10 minutes, failed after 3 until requeued; pause, cancel, replace and requeue';
end $$;

-- ---------------------------------------------------------------------------
-- 5. Genuine members and sample creators; retirement.
update ops.feature_switches set enabled = true where feature = 'reading_sessions';
insert into social.posts (id, author_id, body) values ('00000000-0000-4000-8000-5a3c00a00002', pg_temp.u('0002'), 'Another genuine creator post.');
do $$
declare
  s uuid := pg_temp.u('0011');
  t uuid := pg_temp.u('0012');
  sp uuid := (select q.post_id from ops.sample_post_queue q where q.content_key = 'food-d01-s1');
  tp uuid := (select q.post_id from ops.sample_post_queue q where q.content_key = 'money-d01-s1');
  r jsonb;
  v_like_genuine integer;
  v_like_sample integer;
  v_points bigint;
  v_n integer;
begin
  r := pg_temp.q('0001', 'select to_jsonb(array_agg(x.user_id order by x.topic)) from public.app_sample_creators() x');
  perform pg_temp.ok(r = pg_catalog.jsonb_build_array(pg_temp.u('0013'), s, t), 'members learn the active sample creators: ' || r::text);
  perform pg_temp.ok(pg_temp.q('0015', 'select to_jsonb(count(*)) from public.app_sample_creators()') #>> '{}' ~ 'no_pilot_access', 'non-members are refused');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.app_sample_creators()', 'execute'), 'visitors cannot call it');

  r := pg_temp.q('0001', format('select to_jsonb(public.app_follow(%L, %L))', s, 'discover')) || pg_temp.q('0001', format('select to_jsonb(public.app_follow(%L, %L))', t, 'discover'));
  perform pg_temp.ok(exists (select 1 from social.follows f where f.follower_id = pg_temp.u('0001') and f.creator_id = s)
                     and exists (select 1 from social.follows f where f.follower_id = pg_temp.u('0001') and f.creator_id = t), 'a member follows sample creators: ' || r::text);
  r := pg_temp.q('0001', format('select to_jsonb(public.app_clique_add(%L))', s));
  perform pg_temp.ok(exists (select 1 from social.clique_members c where c.fan_id = pg_temp.u('0001') and c.creator_id = s and c.removed_at is null), 'a member Cliques a sample creator: ' || r::text);
  r := pg_temp.q('0001', format('select public.app_reading_session_start(%L, gen_random_uuid())', sp));
  perform pg_temp.ok(r ? 'session' and (r ->> 'eligible')::boolean, 'a member reads a sample creator''s post: ' || r::text);
  perform pg_temp.ok(exists (select 1 from sim.reading_sessions x where x.member_id = pg_temp.u('0001') and x.post_id = sp), 'the reading session is open');

  -- A save on a sample creator's post earns exactly what a save on a genuine creator's post earns (gam2-v1: 2 points);
  -- a like is recorded the same way too.
  v_like_genuine := (select count(*) from sim.points_ledger where member_id = pg_temp.u('0001'));
  perform pg_temp.q('0001', format('select to_jsonb(public.app_save(%L))', '00000000-0000-4000-8000-5a3c00a00002'));
  perform pg_temp.q('0001', format('select to_jsonb(public.app_like(%L))', '00000000-0000-4000-8000-5a3c00a00002'));
  v_like_genuine := (select count(*) from sim.points_ledger where member_id = pg_temp.u('0001')) - v_like_genuine;
  v_like_sample := (select count(*) from sim.points_ledger where member_id = pg_temp.u('0001'));
  perform pg_temp.q('0001', format('select to_jsonb(public.app_save(%L))', sp));
  perform pg_temp.q('0001', format('select to_jsonb(public.app_like(%L))', sp));
  v_like_sample := (select count(*) from sim.points_ledger where member_id = pg_temp.u('0001')) - v_like_sample;
  perform pg_temp.ok(exists (select 1 from social.likes where user_id = pg_temp.u('0001') and post_id = sp)
                     and exists (select 1 from social.saves where member_id = pg_temp.u('0001') and post_id = sp)
                     and v_like_sample > 0 and v_like_sample = v_like_genuine,
                     format('engaging with a sample post earns as with a genuine post (%s and %s entries)', v_like_sample, v_like_genuine));
  perform pg_temp.ok((select sum(points) filter (where post_id = sp) > 0
                             and (sum(points) filter (where post_id = sp)) = (sum(points) filter (where post_id = '00000000-0000-4000-8000-5a3c00a00002'))
                      from sim.points_ledger where member_id = pg_temp.u('0001')), 'with the same points');
  perform pg_temp.ok((select creator_id = s from sim.points_ledger where member_id = pg_temp.u('0001') and post_id = sp and action = 'save'), 'about the sample creator');

  -- Retirement: the account and its posts leave every member read; nothing is deleted; members keep follows and points.
  v_points := (select coalesce(sum(points), 0) from sim.points_ledger where member_id = pg_temp.u('0001'));
  insert into ops.sample_post_queue (user_id, scheduled_at, body, approved_by, content_key) values (t, now() - interval '3 hours', 'Will not publish.', 'Reviewer', 'money-retired');
  perform pg_temp.refused('retire without a reason', format('select ops.retire_sample_creator(%L, %L, %L)', 'founder', t, ''), 'reason');
  perform ops.retire_sample_creator('founder', t, 'genuine money creators are active (D11)');
  perform pg_temp.refused('retire twice', format('select ops.retire_sample_creator(%L, %L, %L)', 'founder', t, 'again'), 'not an active sample creator');
  v_n := ops.publish_due_sample_posts();
  perform pg_temp.ok(v_n = 0 and (select status = 'approved' from ops.sample_post_queue where content_key = 'money-retired'), 'a retired creator does not publish');
  perform pg_temp.ok(not exists (select 1 from social.visible_members v where v.id = t) and not exists (select 1 from social.listed_members v where v.id = t)
                     and exists (select 1 from social.visible_members v where v.id = s), 'a retired creator leaves the member views');
  r := pg_temp.q('0001', format('select to_jsonb(public.app_follow(%L, null))', pg_temp.u('0013')));
  perform pg_temp.ok(exists (select 1 from social.follows f where f.follower_id = pg_temp.u('0001') and f.creator_id = pg_temp.u('0013'))
                     and pg_temp.q('0001', 'select to_jsonb(array_agg(x.user_id)) from public.app_sample_creators() x') = pg_catalog.jsonb_build_array(pg_temp.u('0013'), s)
                     , 'app_sample_creators leaves the retired creator out');
  perform pg_temp.ok(exists (select 1 from social.posts where id = tp and deleted_at is null) and exists (select 1 from ops.managed_accounts where user_id = t)
                     and exists (select 1 from social.follows where follower_id = pg_temp.u('0001') and creator_id = t)
                     and (select coalesce(sum(points), 0) from sim.points_ledger where member_id = pg_temp.u('0001')) = v_points, 'nothing is deleted; the member keeps follows and points');
  perform pg_temp.refused('a retired sample account still cannot follow', format('insert into social.follows (follower_id, creator_id) values (%L, %L)', t, s), 'sample_account_not_allowed');
  perform pg_temp.refused('provisioning a retired account again', format('select ops.provision_sample_creator(%L, %L, %L, %L, %L, null, %L)', 'founder', t, 'int.money', 'theo_budgets', 'Theo', 'r'), 'retired');
  raise notice 'PASS: sample creators: members follow, Clique, read and like sample creators and earn as with anyone; retirement hides the account and stops its queue, deleting nothing';
end $$;

-- ---------------------------------------------------------------------------
-- 6. Status, the daily check, capacity and privileges.
do $$
declare
  f text;
  v_day_start timestamptz := ((pg_catalog.now() at time zone 'America/Toronto')::date)::timestamp at time zone 'America/Toronto';
begin
  -- The view counts published rows by their scheduled Toronto day. The posts above were scheduled relative to now
  -- (5 hours and 30 minutes ago), so between midnight and 5 am Toronto time some fall on the previous day. Keep the
  -- scenario the same at any time of day: a published row scheduled before today's Toronto midnight moves to that
  -- midnight (never in the future; a real Toronto midnight across daylight saving changes). Rows already today are
  -- unchanged, so outside that window nothing moves.
  update ops.sample_post_queue set scheduled_at = v_day_start
  where user_id = pg_temp.u('0011') and status = 'published' and scheduled_at < v_day_start;
  perform pg_temp.ok((select count(*) >= 2 from ops.sample_post_queue where user_id = pg_temp.u('0011') and status = 'published'), 'the creator published at least two rows');
  perform pg_temp.ok((select today_published >= 2 and approved_remaining = 0 and buffer_days = 0 and buffer_low and not queue_paused
                      from ops.sample_queue_status where user_id = pg_temp.u('0011')), 'the status view');
  perform pg_temp.ok(not exists (select 1 from ops.sample_queue_status where user_id = pg_temp.u('0012')), 'retired creators leave the status view');
  insert into ops.sample_post_queue (user_id, scheduled_at, body, approved_by)
  select pg_temp.u('0013'), ((now() at time zone 'America/Toronto')::date + d + time '12:00') at time zone 'America/Toronto', 'Career day ' || d, 'Reviewer'
  from generate_series(1, 8) d;
  perform pg_temp.ok((select buffer_days = 8 and not buffer_low and approved_remaining = 8 from ops.sample_queue_status where user_id = pg_temp.u('0013')), 'eight days of buffer');
  perform pg_temp.ok((select array_agg(user_id) = array[pg_temp.u('0013')] from ops.sample_daily_shortfall((now() at time zone 'America/Toronto')::date)),
                     'the daily shortfall names the creator with fewer than 2 posts today');
  perform pg_temp.ok((select registrations = (select count(*) from ops.registrations) and members = (select count(*) from ops.member_access) from before_counts),
                     'registration capacity and membership are untouched');
  foreach f in array array['ops.is_sample(uuid)', 'ops.provision_sample_creator(text, uuid, text, text, text, text, text)', 'ops.retire_sample_creator(text, uuid, text)',
                           'ops.publish_due_sample_posts(integer)', 'ops.sample_publish_one(ops.sample_post_queue)', 'ops.sample_queue_add(text, text, text, jsonb, text)',
                           'ops.sample_queue_pause(text, text)', 'ops.sample_queue_resume(text, text)', 'ops.sample_creator_pause(text, uuid, boolean, text)',
                           'ops.sample_post_cancel(text, bigint, text)', 'ops.sample_post_replace(text, bigint, text, text)', 'ops.sample_post_requeue(text, bigint, text)',
                           'ops.sample_daily_shortfall(date)'] loop
    perform pg_temp.ok(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
                       and not has_function_privilege('service_role', f, 'execute'), f || ' is owner only');
  end loop;
  foreach f in array array['ops.managed_accounts', 'ops.sample_actions', 'ops.sample_publishing', 'ops.sample_post_queue', 'ops.sample_publish_log', 'ops.sample_queue_status'] loop
    perform pg_temp.ok(not has_table_privilege('authenticated', f, 'select') and not has_table_privilege('anon', f, 'select')
                       and not has_table_privilege('authenticated', f, 'insert'), f || ' is unreachable to members');
  end loop;
  perform pg_temp.refused('the record is append-only', 'update ops.sample_actions set reason = null', 'append');
  perform pg_temp.refused('the log is append-only', 'delete from ops.sample_publish_log', 'append');
  raise notice 'PASS: sample creators: the status view and daily shortfall; registration capacity untouched; every object is owner only and the records append-only';
end $$;

rollback;
