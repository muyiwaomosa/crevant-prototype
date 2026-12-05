-- TEST ONLY (throwaway databases). SP-UX-003 D7 (20270118100000): Discover
-- eligibility without a topic, creator subjects in every Discover read, the
-- Topics reads and the People cards. One transaction, rolled back.
--
-- Proves:
--   * an uncategorized eligible post appears in For you (app_discover_feed,
--     app_discover_content, and app_discover_for_you's fallback) for a member
--     without preferences; for a member with interests it is tier 2 (outside
--     their interests), named without a topic;
--   * a subject-only post (no legacy slug: int.career) appears in For you with
--     its subject's label and is found under that topic
--     (app_discover_topic_posts), whatever the member's interests; a legacy
--     slug and its subject id find the same posts;
--   * blocked (either way), muted, hidden, deleted, own, followed-creator,
--     suspended-creator and older than 30 days exclusions still hold in each
--     read;
--   * the empty reason is truthful: no no_topics any more; follows_everyone,
--     no_recent_posts, outside_interests_only from real counts;
--   * app_discover_topics: the 22-subject list (creator_profiles on, active
--     version) or the 17 legacy topics (off), each with its source;
--   * app_discover_people_cards: posting topics from public creator subjects,
--     creator topics and their posts' topics, never personal interests; the
--     statement (why follow, else bio, never while hidden); the reason codes
--     matches_interests, shares_interests, new_to_explore; members only.
--
-- People (00000000-0000-4000-8000-0d7e0000xxxx):
--   V 0001 the viewer (no interests)       W 0002 a viewer interested in Food
--   A 0011 an uncategorized post            B 0012 a subject-only post (int.career)
--   L 0013 a Food post (legacy topic)       K 0014 blocked by V
--   U 0015 muted by V                       H 0016 a hidden post, a deleted post, a 40 day old post
--   F 0017 followed by V and W              S 0018 suspended
--   P 0019 People only: no posts, interested in Food (shares W's interest)
\set ON_ERROR_STOP on
begin;

-- Only this file's posts are live (a fixture hidden without deleted_at, as in 300, is set deleted too).
update social.posts set deleted_at = coalesce(hidden_at, now()) where deleted_at is null;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0d7e0000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
-- A query as a member: its jsonb answer, or the error text.
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute sql into r;
  exception when others then
    r := pg_catalog.to_jsonb('ERROR: ' || sqlerrm);
  end;
  reset role;
  return r;
end;
$$;
-- The bodies a read answers, in order, as one text.
create function pg_temp.bodies(m text, fn text) returns text language sql as $$
  select coalesce(pg_temp.q(m, format('select coalesce(jsonb_agg(x.body order by x.n), ''[]'') from (select f.body, row_number() over () as n from %s f) x', fn)) #>> '{}', '');
$$;
create function pg_temp.rows(m text, fn text) returns jsonb language sql as $$
  select pg_temp.q(m, format('select coalesce(jsonb_agg(to_jsonb(f)), ''[]'') from %s f', fn));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'd7-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0019']) n;
reset role;
update public.profiles p set username = 'd7_' || right(p.id::text, 4), display_name = 'D7 ' || right(p.id::text, 4)
where p.id::text like '00000000-0000-4000-8000-0d7e0000%';
select count(ops.grant_member_access(pg_temp.u(n), 'fan', 'd7-test'))
from unnest(array['0001', '0002', '0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0019']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0001', '0002', '0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0019']) n
on conflict do nothing;

-- A taxonomy shaped like tx-0.2: subjects with and without a legacy slug, a proposed one, a deprecated one.
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "d7-test-1", "source": {},
  "nodes": [
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food", "sort_order": 10},
    {"id": "int.money", "kind": "interest", "label": "Money & business", "legacy_slug": "money", "sort_order": 20},
    {"id": "int.career", "kind": "interest", "label": "Career & work", "status": "proposed", "sort_order": 190},
    {"id": "int.old", "kind": "interest", "label": "Old", "status": "deprecated", "sort_order": 300}
  ],
  "mappings": []}$j$, 'test', 'D7 test taxonomy'), 'test', 'D7 test taxonomy');

insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('a001'), pg_temp.u('0001'), 'D7 own post', null, now() - interval '1 hour'),
  (pg_temp.u('a011'), pg_temp.u('0011'), 'D7 A uncategorized', null, now() - interval '2 hours'),
  (pg_temp.u('a012'), pg_temp.u('0012'), 'D7 B career subject', null, now() - interval '3 hours'),
  (pg_temp.u('a013'), pg_temp.u('0013'), 'D7 L food', 'food', now() - interval '4 hours'),
  (pg_temp.u('a014'), pg_temp.u('0014'), 'D7 K blocked', null, now() - interval '2 hours'),
  (pg_temp.u('a015'), pg_temp.u('0015'), 'D7 U muted', null, now() - interval '2 hours'),
  (pg_temp.u('a016'), pg_temp.u('0016'), 'D7 H hidden', null, now() - interval '2 hours'),
  (pg_temp.u('a116'), pg_temp.u('0016'), 'D7 H deleted', null, now() - interval '2 hours'),
  (pg_temp.u('a216'), pg_temp.u('0016'), 'D7 H old', null, now() - interval '40 days'),
  (pg_temp.u('a017'), pg_temp.u('0017'), 'D7 F followed', null, now() - interval '2 hours'),
  (pg_temp.u('a018'), pg_temp.u('0018'), 'D7 S suspended', null, now() - interval '2 hours');
-- B's own subject, as app_set_post_labels stores it (source creator, accepted); a blocked creator's subject too.
insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
select pg_temp.u(p), repeat('d', 64), 'interest', 'int.career', 'primary', 'explicit', 'creator', 'accepted', 'd7-test-1'
from unnest(array['a012', 'a014']) p;
update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.u('a016');
update social.posts set deleted_at = now() where id = pg_temp.u('a116');
-- K blocked V (V's reads never show K); W blocked K (W's never do either: a block counts either way).
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0014'), pg_temp.u('0001')), (pg_temp.u('0002'), pg_temp.u('0014'));
insert into social.mutes (member_id, creator_id) values (pg_temp.u('0001'), pg_temp.u('0015'));
insert into social.follows (follower_id, creator_id) values (pg_temp.u('0001'), pg_temp.u('0017')), (pg_temp.u('0002'), pg_temp.u('0017'));
insert into ops.enforcements (member_id, level, reason, ends_at) values (pg_temp.u('0018'), 'suspension', 'spam', now() + interval '7 days');
insert into social.member_topics (user_id, topic) values (pg_temp.u('0002'), 'food'), (pg_temp.u('0019'), 'food');
select pg_temp.switch('creator_profiles', true);
select pg_temp.switch('discover_affinity', false);
select pg_temp.switch('goal_discover', false);

-- ===========================================================================
-- 1. For you, a member without preferences: every eligible post, with or without a topic; the exclusions hold.
do $$
declare
  feed text := pg_temp.bodies('0001', 'public.app_discover_feed(null, 50)');
  content text := pg_temp.bodies('0001', 'public.app_discover_content(null, 50)');
  b jsonb := (select x from jsonb_array_elements(pg_temp.rows('0001', 'public.app_discover_feed(null, 50)')) x where x ->> 'body' = 'D7 B career subject');
  a jsonb := (select x from jsonb_array_elements(pg_temp.rows('0001', 'public.app_discover_feed(null, 50)')) x where x ->> 'body' = 'D7 A uncategorized');
begin
  if feed !~ 'D7 A uncategorized' or feed !~ 'D7 B career subject' or feed !~ 'D7 L food'
     or feed ~ 'own|blocked|muted|hidden|deleted|old|followed|suspended' then
    raise exception 'FAIL: D7: For you without preferences: %', feed;
  end if;
  if content !~ 'D7 A uncategorized' or content !~ 'D7 B career subject' or content ~ 'own|blocked|muted|hidden|deleted|old|followed|suspended' then
    raise exception 'FAIL: D7: app_discover_content without preferences: %', content;
  end if;
  if (a ->> 'tier')::integer <> 1 or a ->> 'topic' is not null or a ->> 'topic_label' is not null
     or a ->> 'reason' <> 'New on Splitpost. Choose interests to tailor this' then
    raise exception 'FAIL: D7: an uncategorized post is not named as such: %', a;
  end if;
  if b ->> 'topic' is not null or b ->> 'topic_label' <> 'Career & work' or b ->> 'reason' <> 'New in Career & work. Choose interests to tailor this' then
    raise exception 'FAIL: D7: a subject-only post does not carry its subject: %', b;
  end if;
  if pg_temp.q('0001', 'select to_jsonb(public.app_discover_empty_reason())') <> 'null'::jsonb then
    raise exception 'FAIL: D7: an empty reason while For you has posts: %', pg_temp.q('0001', 'select to_jsonb(public.app_discover_empty_reason())');
  end if;
  raise notice 'PASS: D7: For you (and app_discover_content) for a member without preferences shows uncategorized and subject-only posts beside categorized ones, each named truthfully; own, blocked, muted, hidden, deleted, older than 30 days, followed and suspended creators'' posts never appear';
end $$;

-- 2. The same with discover_affinity on, and through app_discover_for_you's fallback (goal_discover on, no signals).
select pg_temp.switch('discover_affinity', true);
select pg_temp.switch('goal_discover', true);
do $$
declare
  feed text := pg_temp.bodies('0001', 'public.app_discover_feed(null, 50)');
  fy jsonb := pg_temp.q('0001', 'select public.app_discover_for_you(30)');
  fyb text := (select string_agg(x ->> 'body', ' | ') from jsonb_array_elements(fy -> 'items') x);
begin
  if feed !~ 'D7 A uncategorized' or feed !~ 'D7 B career subject' or feed ~ 'own|blocked|muted|hidden|deleted|old|followed|suspended' then
    raise exception 'FAIL: D7: For you (affinity on) without preferences: %', feed;
  end if;
  if fy ->> 'mode' <> 'fallback' or fyb !~ 'D7 A uncategorized' or fyb !~ 'D7 B career subject'
     or fyb ~ 'own|blocked|muted|hidden|deleted|old|followed|suspended' then
    raise exception 'FAIL: D7: For you''s fallback without preferences: %', fy;
  end if;
  raise notice 'PASS: D7: with discover_affinity on, and in app_discover_for_you''s fallback (goal_discover on, no signals), the same posts, the same exclusions';
end $$;
select pg_temp.switch('discover_affinity', false);
select pg_temp.switch('goal_discover', false);

-- 3. A member with interests (W: Food): Food first; uncategorized and other subjects outside their interests.
do $$
declare
  r jsonb := pg_temp.rows('0002', 'public.app_discover_feed(null, 50)');
  a jsonb := (select x from jsonb_array_elements(r) x where x ->> 'body' = 'D7 A uncategorized');
  l jsonb := (select x from jsonb_array_elements(r) x where x ->> 'body' = 'D7 L food');
begin
  if (l ->> 'tier')::integer <> 1 or (a ->> 'tier')::integer <> 2 or a ->> 'reason' <> 'New on Splitpost, outside your interests'
     or (select (x ->> 'tier')::integer from jsonb_array_elements(r) x where x ->> 'body' = 'D7 B career subject') <> 2 then
    raise exception 'FAIL: D7: a member with interests: %', r;
  end if;
  if pg_temp.q('0002', 'select to_jsonb(public.app_discover_empty_reason())') <> 'null'::jsonb then
    raise exception 'FAIL: D7: an empty reason with posts in the member''s interests';
  end if;
  -- app_discover_content keeps its relevance filter: a member with interests sees their interests only.
  if pg_temp.bodies('0002', 'public.app_discover_content(null, 50)') <> '["D7 L food"]' then
    raise exception 'FAIL: D7: app_discover_content for a member with interests: %', pg_temp.bodies('0002', 'public.app_discover_content(null, 50)');
  end if;
  raise notice 'PASS: D7: a member with interests sees them first; uncategorized and other-subject posts are tier 2, outside their interests';
end $$;

-- ===========================================================================
-- 4. Topics: the list, and a topic's posts whatever the member's interests.
do $$
declare
  t jsonb := pg_temp.rows('0001', 'public.app_discover_topics()');
  career text := pg_temp.bodies('0002', 'public.app_discover_topic_posts(''int.career'', 50)');
begin
  if (select string_agg(x ->> 'id' || ':' || coalesce(x ->> 'legacy_slug', '-') || ':' || (x ->> 'source'), ',' order by (x ->> 'sort')::integer) from jsonb_array_elements(t) x)
     <> 'int.food:food:taxonomy,int.money:money:taxonomy,int.career:-:taxonomy' then
    raise exception 'FAIL: D7: the Discover topics with a taxonomy: %', t;
  end if;
  -- W is interested in Food only; Career still finds B, and nothing blocked (K's career post), own or followed.
  if career <> '["D7 B career subject"]' then
    raise exception 'FAIL: D7: a subject-only post under its topic: %', career;
  end if;
  if pg_temp.bodies('0001', 'public.app_discover_topic_posts(''int.food'', 50)') <> '["D7 L food"]'
     or pg_temp.bodies('0001', 'public.app_discover_topic_posts(''food'', 50)') <> '["D7 L food"]'
     or pg_temp.q('0001', 'select to_jsonb(count(*)) from public.app_discover_topic_posts(''int.old'', 5)') #>> '{}' !~ 'unknown_topic'
     or pg_temp.q('0001', 'select to_jsonb(count(*)) from public.app_discover_topic_posts(''nope'', 5)') #>> '{}' !~ 'unknown_topic' then
    raise exception 'FAIL: D7: a topic by subject id or legacy slug, or an unknown topic';
  end if;
  if (select x ->> 'reason' from jsonb_array_elements(pg_temp.rows('0001', 'public.app_discover_topic_posts(''int.career'', 50)')) x) <> 'In Career & work, the topic you chose' then
    raise exception 'FAIL: D7: a topic''s posts give the wrong reason';
  end if;
  raise notice 'PASS: D7: Topics lists the selectable subjects of the active taxonomy in order (never a deprecated one); a subject-only post is found under its topic whatever the member''s interests; a subject id and its legacy slug find the same posts; unknown topics are refused; blocked posts never appear';
end $$;
-- creator_profiles off: the 17 legacy topics, and subjects are not read.
select pg_temp.switch('creator_profiles', false);
do $$
declare
  t jsonb := pg_temp.rows('0001', 'public.app_discover_topics()');
begin
  if jsonb_array_length(t) <> (select count(*) from social.topics where active)
     or exists (select 1 from jsonb_array_elements(t) x where x ->> 'source' <> 'legacy' or x ->> 'id' <> x ->> 'legacy_slug') then
    raise exception 'FAIL: D7: the legacy topic fallback: %', t;
  end if;
  if pg_temp.q('0001', 'select to_jsonb(count(*)) from public.app_discover_topic_posts(''int.career'', 5)') #>> '{}' !~ 'unknown_topic'
     or pg_temp.bodies('0001', 'public.app_discover_topic_posts(''food'', 50)') <> '["D7 L food"]' then
    raise exception 'FAIL: D7: topic posts with creator_profiles off';
  end if;
  -- The subject-only post is still eligible, as an uncategorized post.
  if (select x ->> 'topic_label' from jsonb_array_elements(pg_temp.rows('0001', 'public.app_discover_feed(null, 50)')) x where x ->> 'body' = 'D7 B career subject') is not null then
    raise exception 'FAIL: D7: a creator subject read while creator_profiles is off';
  end if;
  raise notice 'PASS: D7: with creator_profiles off Topics falls back to the 17 legacy topics (source legacy), subjects are not read, and a subject-only post stays eligible as uncategorized';
end $$;
select pg_temp.switch('creator_profiles', true);

-- ===========================================================================
-- 5. The empty reason, from real counts.
do $$
begin
  -- Only an uncategorized post left (W, interested in Food): shown, outside interests only.
  perform set_config('request.jwt.claims', '', true);
  insert into social.follows (follower_id, creator_id) select pg_temp.u('0002'), pg_temp.u(n) from unnest(array['0012', '0013']) n;
  if pg_temp.q('0002', 'select to_jsonb(public.app_discover_empty_reason())') #>> '{}' <> 'outside_interests_only'
     or pg_temp.bodies('0002', 'public.app_discover_feed(null, 50)') !~ 'D7 A uncategorized' then
    raise exception 'FAIL: D7: only an uncategorized post: %', pg_temp.q('0002', 'select to_jsonb(public.app_discover_empty_reason())');
  end if;
  -- Following everyone: empty, follows_everyone.
  insert into social.follows (follower_id, creator_id)
  select pg_temp.u('0002'), m.id from public.profiles m where m.id::text like '00000000-0000-4000-8000-0d7e0000%' and m.id <> pg_temp.u('0002')
  on conflict do nothing;
  insert into social.follows (follower_id, creator_id)
  select pg_temp.u('0002'), p.id from public.profiles p where p.id <> pg_temp.u('0002')
  on conflict do nothing;
  if pg_temp.q('0002', 'select to_jsonb(public.app_discover_empty_reason())') #>> '{}' <> 'follows_everyone'
     or pg_temp.bodies('0002', 'public.app_discover_feed(null, 50)') <> '[]' then
    raise exception 'FAIL: D7: following everyone: %', pg_temp.q('0002', 'select to_jsonb(public.app_discover_empty_reason())');
  end if;
  -- Nothing recent from anyone unfollowed (P has no posts): no_recent_posts, never no_topics.
  delete from social.follows where follower_id = pg_temp.u('0002') and creator_id = pg_temp.u('0019');
  if pg_temp.q('0002', 'select to_jsonb(public.app_discover_empty_reason())') #>> '{}' <> 'no_recent_posts' then
    raise exception 'FAIL: D7: nothing recent: %', pg_temp.q('0002', 'select to_jsonb(public.app_discover_empty_reason())');
  end if;
  delete from social.follows where follower_id = pg_temp.u('0002') and creator_id <> pg_temp.u('0017');
  raise notice 'PASS: D7: the empty reason is truthful: outside_interests_only when only an uncategorized post is left, follows_everyone, no_recent_posts; never no_topics';
end $$;

-- ===========================================================================
-- 6. People cards.
-- L declared Food as what they post about, a why-follow and a bio; A only a bio, and personal interests (Money) that
-- must never show as posting topics; B a public creator subject (Career); P shares W's interest (Food) and posts nothing;
-- U's details are hidden by a moderator.
insert into social.creator_topics (user_id, topic) values (pg_temp.u('0013'), 'food'), (pg_temp.u('0015'), 'money');
insert into social.member_topics (user_id, topic) values (pg_temp.u('0011'), 'money');
insert into social.creator_subjects (user_id, node_id, kind) values (pg_temp.u('0012'), 'int.career', 'interest');
insert into social.creator_profile_settings (user_id, subjects_public) values (pg_temp.u('0012'), true);
insert into social.profile_details (user_id, bio, follow_reason, onboarded_at) values
  (pg_temp.u('0013'), 'L bio, never shown over the why follow', 'Weeknight dinners in thirty minutes.', now()),
  (pg_temp.u('0011'), 'Notes on everything.', null, now()),
  (pg_temp.u('0015'), 'Hidden bio', 'Hidden why', now())
on conflict (user_id) do update set bio = excluded.bio, follow_reason = excluded.follow_reason;
update social.profile_details set hidden_at = now() where user_id = pg_temp.u('0015');
do $$
declare
  w jsonb := pg_temp.rows('0002', 'public.app_discover_people_cards(null, null, 50)');
  v jsonb := pg_temp.rows('0001', 'public.app_discover_people_cards(null, null, 50)');
  c jsonb;
begin
  c := (select x from jsonb_array_elements(w) x where x ->> 'id' = pg_temp.u('0013')::text);
  if c ->> 'reason' <> 'matches_interests' or c ->> 'statement' <> 'Weeknight dinners in thirty minutes.' or c ->> 'statement_source' <> 'follow_reason'
     or c -> 'posting_topics' <> '[{"id": "int.food", "label": "Food & cooking", "legacy_slug": "food"}]'::jsonb then
    raise exception 'FAIL: D7 people: a creator posting in the member''s interest: %', c;
  end if;
  c := (select x from jsonb_array_elements(w) x where x ->> 'id' = pg_temp.u('0019')::text);
  if c ->> 'reason' <> 'shares_interests' or c -> 'posting_topics' <> '[]'::jsonb or c ->> 'statement' is not null then
    raise exception 'FAIL: D7 people: a member sharing an interest, no posting topic matching: %', c;
  end if;
  c := (select x from jsonb_array_elements(w) x where x ->> 'id' = pg_temp.u('0011')::text);
  if c ->> 'reason' <> 'new_to_explore' or c -> 'posting_topics' <> '[]'::jsonb or c ->> 'statement' <> 'Notes on everything.' or c ->> 'statement_source' <> 'bio' then
    raise exception 'FAIL: D7 people: personal interests shown as posting topics, or the bio fallback: %', c;
  end if;
  c := (select x from jsonb_array_elements(w) x where x ->> 'id' = pg_temp.u('0012')::text);
  if c ->> 'reason' <> 'new_to_explore' or c -> 'posting_topics' <> '[{"id": "int.career", "label": "Career & work", "legacy_slug": null}]'::jsonb then
    raise exception 'FAIL: D7 people: a public creator subject: %', c;
  end if;
  c := (select x from jsonb_array_elements(w) x where x ->> 'id' = pg_temp.u('0015')::text);
  if c ->> 'statement' is not null or c -> 'posting_topics' <> '[]'::jsonb then
    raise exception 'FAIL: D7 people: hidden details shown: %', c;
  end if;
  -- Order: matches, then shares, then the rest; never a follower count; members only; blocked never listed.
  if (select array_agg(x ->> 'reason' order by o) from jsonb_array_elements(w) with ordinality e(x, o)) is distinct from
     (select array_agg(x ->> 'reason' order by array_position(array['matches_interests', 'shares_interests', 'new_to_explore'], x ->> 'reason'), o)
      from jsonb_array_elements(w) with ordinality e(x, o))
     or exists (select 1 from jsonb_array_elements(w) x where x ? 'follower_count')
     or exists (select 1 from jsonb_array_elements(v) x where x ->> 'id' = pg_temp.u('0014')::text) then
    raise exception 'FAIL: D7 people: order, follower counts or a blocked member: %', w;
  end if;
  raise notice 'PASS: D7 people: posting topics from public creator subjects and creator topics (never personal interests), the why follow before the bio and nothing while hidden; matches_interests, shares_interests and new_to_explore decided on the server, in that order; no follower counts; blocked members never listed';
end $$;
-- Members only.
do $$
begin
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin
    perform public.app_discover_topics();
    raise exception 'FAIL: D7: a visitor read the Discover topics';
  exception when insufficient_privilege then null;
  end;
  reset role;
  raise notice 'PASS: D7: visitors cannot call the new reads';
end $$;

rollback;
