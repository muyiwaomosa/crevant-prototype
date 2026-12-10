-- TEST ONLY (throwaway databases). SP-UX-002 v1.3 — Engagement & Experience Update, S5 (20270126600000): Home
-- recommendations, coverage protection and reach evaluation. One transaction, rolled back. Proves:
--   * switch off: app_home_page is exactly app_home_feed_page (the five new columns null); "Show fewer" refused;
--   * mixing (4 or more relationship rows): every relationship row kept in its exact order, suggestions added at most
--     1 in every 5 positions as the app shows the page, never inside or right after the unseen Clique block; only
--     interest matches; labelled; at most 2 per creator; at least 1 in 3 from a new creator; only relationship rows
--     recorded as served;
--   * every exclusion: followed creators, the member's own posts, sample (managed) and official accounts, blocked
--     either way, muted either way, already viewed, reposted by someone followed (a relationship row instead), hidden,
--     deleted, reported and awaiting moderation, older than 7 days;
--   * cold start: relationship rows first, then up to one page: interest matches, then popular posts (at most 2 per
--     creator), with "Picked for you" or "More from your interests"; high-sensitivity topics only with consent and
--     never named;
--   * suggestions_on false and the 30-day "Show fewer" snooze (invalid topic, rate limit);
--   * coverage: a displaced or reordered relationship row (crafted page) suspends the switch in the same transaction
--     with history and an alert; Home still returns every relationship row; the founder turns it back on;
--   * the fail-safe: no healthy measurement, no suggestions; the daily check suspends with history and an alert;
--   * reach: the statistics from real pairs; the four states from synthetic statistics, insufficient_data below 1,000
--     active members (with what is short) and nothing acting, normal, warning (also a large unconfirmed decline),
--     confirmed_deterioration after 3 days, suspending; the before-and-after view;
--   * the founder read is founder only; every new table is closed to members;
--   * the measures (AC-10-2): suggestion share counted per all-view page, topic and tag taps, follows by source (a
--     Follow on a suggestion records 'suggestion', with no point or reward), topics per post; and AC-10-3: sample,
--     synthetic, test and official activity is left out of every measure and of the reach pairs.
--
--   F 01 founder   M 02 member   R 03 followed creator   Q 04 Clique creator   S 05 established creator (football)
--   W 06 new creator (football)   P 07 creator (recipes)   X 08 sample creator   B 09 blocked by M   T 10 mutes M
--   U 11 muted by M   N 12 new member   H 13 creator (prayer, high sensitivity)   O 14 official account
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d15000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if m is null then
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated, anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- Home for a member, rows in order.
create function pg_temp.home(m text, f text default 'all') returns jsonb language sql as $$
  select pg_temp.q(m, format('select coalesce(jsonb_agg(to_jsonb(x) - ''ordinality'' order by x.ordinality), ''[]''::jsonb) from public.app_home_page(%L, null, null, 20) with ordinality x', f));
$$;
create function pg_temp.feed(m text, f text default 'all') returns jsonb language sql as $$
  select pg_temp.q(m, format('select coalesce(jsonb_agg(to_jsonb(x) - ''ordinality'' order by x.ordinality), ''[]''::jsonb) from public.app_home_feed_page(%L, null, null, 20) with ordinality x', f));
$$;
create function pg_temp.s5_columns() returns text[] language sql immutable as $$
  select array['is_suggestion', 'suggestion_reason', 'suggestion_topic', 'suggestion_label', 'divider'] $$;
create function pg_temp.rel(r jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(e - pg_temp.s5_columns() order by o), '[]'::jsonb)
  from jsonb_array_elements(r) with ordinality x(e, o) where not coalesce((e ->> 'is_suggestion')::boolean, false);
$$;
create function pg_temp.sugg(r jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(e order by o), '[]'::jsonb)
  from jsonb_array_elements(r) with ordinality x(e, o) where coalesce((e ->> 'is_suggestion')::boolean, false);
$$;
create function pg_temp.authors(r jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e ->> 'author_id')::uuid order by o), '{}') from jsonb_array_elements(r) with ordinality x(e, o);
$$;
create function pg_temp.ids(r jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e ->> 'id')::uuid order by o), '{}') from jsonb_array_elements(r) with ordinality x(e, o);
$$;
create function pg_temp.label(post text, node text) returns void language sql as $$
  insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, source, review_state, taxonomy_version)
  values (pg_temp.u(post), md5(post) || md5(post || 'x'), 'topic', node, 'explicit', 'creator', 'accepted', 'ux13-s5-test-1');
$$;
create function pg_temp.healthy() returns void language sql as $$
  insert into analytics.home_measure_runs (through_day, posts, ok) values (current_date - 8, 0, true);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'ux13s5-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '07', '08', '09', '10', '11', '12', '13', '14']) n;
-- W is a new account (3 days old).
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
values (pg_temp.u('06'), 'ux13s5-06@example.test', now() - interval '3 days', '{}', now() - interval '3 days');
reset role;
update public.profiles set username = 'ux13s5_' || right(id::text, 2), display_name = 'Suggest Tester ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000d15000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('ux13s5-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'ux13s5-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ux13s5-test')
from unnest(array['02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14']) n
on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'ux13 s5 test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'ux13 s5 test: none required');
-- X is a Splitpost-managed sample creator; O the official account.
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by)
values (pg_temp.u('08'), 'sample_creator', 'int.sports', 'Sample', 'ux13s5-test');
delete from social.official_account;
insert into social.official_account (user_id, set_up_by) values (pg_temp.u('14'), 'ux13s5-test');

select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "ux13-s5-test-1", "source": {},
  "nodes": [
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.sports", "kind": "interest", "label": "Sports", "legacy_slug": "sports"},
    {"id": "int.faith", "kind": "interest", "label": "Faith & Spirituality", "legacy_slug": "faith", "sensitivity": "high"},
    {"id": "top.recipes", "kind": "topic", "parent": "int.food", "label": "Home cooking & recipes"},
    {"id": "top.football", "kind": "topic", "parent": "int.sports", "label": "Football (Soccer)"},
    {"id": "top.prayer", "kind": "topic", "parent": "int.faith", "label": "Prayer", "sensitivity": "high"}
  ],
  "mappings": []}$j$, 'test', 'ux13 s5 test taxonomy'), 'test', 'ux13 s5 test taxonomy');

-- Only this test's posts are live.
update social.posts set deleted_at = coalesce(hidden_at, now()) where deleted_at is null and author_id::text not like '00000000-0000-4000-8000-0000d15000%';
-- R: nine recent posts and one 10 days old (measured for reach). Q (Clique): two unseen. S: football, four recent
-- (established) plus one M viewed, one hidden, one reported and one 8 days old. W (new): three football. P: recipes,
-- one reposted by R. X, B, T, U, O and M: one football post each. H: one prayer post.
insert into social.posts (id, author_id, body, created_at)
select pg_temp.u('a' || g), pg_temp.u('03'), 'R post ' || g, now() - (g * 3 || ' hours')::interval from generate_series(1, 9) g;
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('9a'), pg_temp.u('03'), 'R, ten days ago.', now() - interval '10 days'),
  (pg_temp.u('b1'), pg_temp.u('04'), 'Q unseen 1.', now() - interval '1 hour'),
  (pg_temp.u('b2'), pg_temp.u('04'), 'Q unseen 2.', now() - interval '5 hours'),
  (pg_temp.u('c1'), pg_temp.u('05'), 'S football 1.', now() - interval '2 hours'),
  (pg_temp.u('c2'), pg_temp.u('05'), 'S football 2.', now() - interval '4 hours'),
  (pg_temp.u('c3'), pg_temp.u('05'), 'S football 3.', now() - interval '6 hours'),
  (pg_temp.u('c4'), pg_temp.u('05'), 'S football 4.', now() - interval '8 hours'),
  (pg_temp.u('c5'), pg_temp.u('05'), 'S football, M viewed it.', now() - interval '10 hours'),
  (pg_temp.u('c6'), pg_temp.u('05'), 'S football, hidden.', now() - interval '11 hours'),
  (pg_temp.u('c7'), pg_temp.u('05'), 'S football, reported.', now() - interval '12 hours'),
  (pg_temp.u('c8'), pg_temp.u('05'), 'S football, 8 days ago.', now() - interval '8 days'),
  (pg_temp.u('d1'), pg_temp.u('06'), 'W football 1.', now() - interval '3 hours'),
  (pg_temp.u('d2'), pg_temp.u('06'), 'W football 2.', now() - interval '7 hours'),
  (pg_temp.u('d3'), pg_temp.u('06'), 'W football 3.', now() - interval '9 hours'),
  (pg_temp.u('e1'), pg_temp.u('07'), 'P recipes, reposted by R.', now() - interval '20 hours'),
  (pg_temp.u('e2'), pg_temp.u('07'), 'P recipes 2.', now() - interval '21 hours'),
  (pg_temp.u('e3'), pg_temp.u('07'), 'P recipes 3.', now() - interval '22 hours'),
  (pg_temp.u('e4'), pg_temp.u('07'), 'P recipes 4.', now() - interval '23 hours'),
  (pg_temp.u('f1'), pg_temp.u('08'), 'X sample football.', now() - interval '2 hours'),
  (pg_temp.u('f2'), pg_temp.u('09'), 'B football.', now() - interval '2 hours'),
  (pg_temp.u('f3'), pg_temp.u('10'), 'T football.', now() - interval '2 hours'),
  (pg_temp.u('f4'), pg_temp.u('11'), 'U football.', now() - interval '2 hours'),
  (pg_temp.u('f5'), pg_temp.u('02'), 'M own football.', now() - interval '2 hours'),
  (pg_temp.u('f6'), pg_temp.u('14'), 'O official football.', now() - interval '2 hours'),
  (pg_temp.u('9b'), pg_temp.u('13'), 'H prayer.', now() - interval '2 hours');
update social.posts set deleted_at = created_at + interval '1 minute', hidden_at = created_at + interval '1 minute' where id = pg_temp.u('c6');
select pg_temp.label(x, 'top.football') from unnest(array['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'd1', 'd2', 'd3', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6']) x;
select pg_temp.label(x, 'top.recipes') from unnest(array['e1', 'e2', 'e3', 'e4']) x;
select pg_temp.label('9b', 'top.prayer');
insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority)
values (pg_temp.u('12'), 'post', pg_temp.u('c7'), pg_temp.u('05'), 'spam', false);

insert into social.follows (follower_id, creator_id, followed_at) values
  (pg_temp.u('02'), pg_temp.u('03'), now() - interval '30 days'),
  (pg_temp.u('02'), pg_temp.u('04'), now() - interval '30 days');
insert into social.clique_members (fan_id, creator_id) values (pg_temp.u('02'), pg_temp.u('04'));
insert into social.reposts (reposter_id, post_id) values (pg_temp.u('03'), pg_temp.u('e1'));
insert into social.repost_firsts (reposter_id, post_id, first_at) values (pg_temp.u('03'), pg_temp.u('e1'), now() - interval '19 hours')
on conflict do nothing;
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('09'));
insert into social.mutes (member_id, creator_id) values (pg_temp.u('10'), pg_temp.u('02')), (pg_temp.u('02'), pg_temp.u('11'));
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('02'), pg_temp.u('c5'), now() - interval '1 hour', 'visible');
-- M likes football; N likes Sports and (without consent yet) Faith.
delete from social.member_interest_nodes where member_id::text like '00000000-0000-4000-8000-0000d15000%';
insert into social.member_interest_nodes (member_id, node_id, source) values
  (pg_temp.u('02'), 'top.football', 'member'), (pg_temp.u('12'), 'int.sports', 'member'), (pg_temp.u('12'), 'int.faith', 'member');
-- The first activation of suggestions, 9 days ago (for the before-and-after view), and Home measurement healthy.
insert into ops.feature_switch_events (feature, enabled, reason, changed_by, changed_at)
values ('ux13_home_suggestions', true, 'ux13 s5 test: first activation', 'founder:' || pg_temp.u('01'), now() - interval '9 days');
insert into ops.feature_switch_events (feature, enabled, reason, changed_by, changed_at)
values ('ux13_home_suggestions', false, 'ux13 s5 test: off again', 'founder:' || pg_temp.u('01'), now() - interval '9 days' + interval '1 minute');
delete from analytics.home_served; delete from analytics.home_loads; delete from analytics.home_measure_runs;
delete from analytics.home_reach_states; delete from analytics.home_reach_daily;
update ops.ux13_settings set measure_home = true;
select pg_temp.healthy();

-- ===========================================================================
-- 1. Off: exactly as before.
do $$
declare
  f text;
  a jsonb;
  b jsonb;
begin
  perform pg_temp.ok(not ops.feature_on('ux13_home_suggestions'), 'the switch starts off');
  foreach f in array array['all', 'following', 'clique'] loop
    a := pg_temp.feed('02', f);
    b := pg_temp.home('02', f);
    perform pg_temp.ok(not (b ? 'error') and jsonb_array_length(b) = jsonb_array_length(a), 'off: same number of rows for ' || f);
    perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(b) e, jsonb_each(e) kv where kv.key = any (pg_temp.s5_columns()) and kv.value <> 'null'::jsonb),
                       'off: the new columns are null for ' || f);
    perform pg_temp.ok((select jsonb_agg(e - pg_temp.s5_columns()) from jsonb_array_elements(b) e) is not distinct from
                       (select jsonb_agg(e) from jsonb_array_elements(a) e), 'off: identical rows and order for ' || f);
  end loop;
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_home_show_fewer(''top.football'')')) ~ 'not_available', 'off: Show fewer refused');
  raise notice 'PASS: ux13 home suggestions: off, app_home_page is exactly app_home_feed_page in every filter (the new columns null); Show fewer refused';
end $$;

-- ===========================================================================
-- 2. Mixing, exclusions, caps, served records.
do $$
declare
  a jsonb;
  b jsonb;
  s jsonb;
  clique uuid[];
  shown uuid[];
  flags boolean[];
  i integer;
  bad uuid[];
begin
  perform pg_temp.switch('ux13_home_suggestions', true);
  delete from analytics.home_served;
  delete from analytics.home_mix_daily;
  a := pg_temp.feed('02');
  b := pg_temp.home('02');
  s := pg_temp.sugg(b);
  perform pg_temp.ok(not (b ? 'error'), 'Home works: ' || b::text);
  perform pg_temp.ok(jsonb_array_length(a) = 13, 'thirteen relationship rows (R, Q, the repost of P, R''s old post): ' || jsonb_array_length(a));
  perform pg_temp.ok(pg_temp.rel(b) = a, 'every relationship row, in its exact order, nothing removed');
  perform pg_temp.ok(jsonb_array_length(b) = jsonb_array_length(a) + jsonb_array_length(s), 'the page grows by the suggestions');
  perform pg_temp.ok(jsonb_array_length(s) = 3, 'three suggestions for 11 rows after a Clique block of 2: ' || jsonb_array_length(s));
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(pg_temp.rel(b)) e where e ? 'is_suggestion'), 'relationship rows marked as such');
  perform pg_temp.ok((select bool_and(e ->> 'is_suggestion' = 'false') from jsonb_array_elements(b) e where e ->> 'is_suggestion' <> 'true'), 'is_suggestion false on relationship rows');
  -- As the app shows it: the unseen Clique block first, then the rest without it.
  clique := pg_temp.ids(pg_temp.q('02', 'select coalesce(jsonb_agg(to_jsonb(p)), ''[]'') from public.app_home_priority(10) p'));
  perform pg_temp.ok(clique = array[pg_temp.u('b1'), pg_temp.u('b2')], 'the Clique block is Q''s two unseen posts');
  flags := array(select false from unnest(clique))
        || array(select coalesce((e ->> 'is_suggestion')::boolean, false) from jsonb_array_elements(b) with ordinality x(e, o)
                 where not ((e ->> 'id')::uuid = any (clique)) order by o);
  for i in 1 .. cardinality(flags) loop
    if flags[i] then
      perform pg_temp.ok(i % 5 = 0, 'a suggestion only at every 5th position as shown: ' || i);
      perform pg_temp.ok(i > cardinality(clique), 'never inside the Clique block');
    end if;
  end loop;
  for i in 2 .. jsonb_array_length(b) loop
    if (b -> (i - 1) ->> 'is_suggestion') = 'true' then
      perform pg_temp.ok(not ((b -> (i - 2) ->> 'id')::uuid = any (clique)), 'no suggestion follows a Clique block row');
    end if;
  end loop;
  -- Only interest matches while mixing, each labelled with the interest.
  perform pg_temp.ok((select bool_and(e ->> 'suggestion_reason' = 'interest' and e ->> 'suggestion_label' = 'Suggested for you · because you like Football (Soccer)'
                                      and e ->> 'suggestion_topic' = 'top.football' and e ->> 'divider' is null)
                      from jsonb_array_elements(s) e), 'interest matches only, labelled: ' || s::text);
  -- Exclusions: only S's and W's live, unviewed, unreported football posts of the last 7 days.
  bad := array(select (e ->> 'id')::uuid from jsonb_array_elements(s) e
               where not ((e ->> 'id')::uuid = any (array[pg_temp.u('c1'), pg_temp.u('c2'), pg_temp.u('c3'), pg_temp.u('c4'),
                                                         pg_temp.u('d1'), pg_temp.u('d2'), pg_temp.u('d3')])));
  perform pg_temp.ok(cardinality(bad) = 0, 'nothing excluded is suggested: ' || bad::text);
  -- Caps: at most 2 per creator; at least 1 in 3 from the new creator W.
  perform pg_temp.ok((select max(c) from (select count(*) c from unnest(pg_temp.authors(s)) au group by au) x) <= 2, 'at most 2 per creator');
  perform pg_temp.ok(pg_temp.u('06') = any (pg_temp.authors(s)), 'at least 1 in 3 from a new creator');
  -- Served: relationship rows only.
  perform pg_temp.ok((select count(*) from analytics.home_served where member_id = pg_temp.u('02')) = jsonb_array_length(a)
                     and not exists (select 1 from analytics.home_served where member_id = pg_temp.u('02') and post_id = any (pg_temp.ids(s))),
                     'only relationship rows are recorded as served');
  -- Suggestion share (AC-10-2): the page's rows are counted, relationship rows and suggestions by reason.
  perform pg_temp.ok((select to_jsonb(m) - 'day' from analytics.home_mix_daily m) = '{"pages": 1, "relationship": 13, "interest": 3, "popular": 0}'::jsonb,
                     'the suggestion share counts the page: ' || coalesce((select to_jsonb(m)::text from analytics.home_mix_daily m), 'none'));
  perform pg_temp.ok(not exists (select 1 from ops.home_alerts), 'a normal page raises no alert');
  -- The Following and Clique filters never get suggestions.
  perform pg_temp.ok(jsonb_array_length(pg_temp.sugg(pg_temp.home('02', 'following'))) = 0
                     and jsonb_array_length(pg_temp.sugg(pg_temp.home('02', 'clique'))) = 0, 'no suggestion in the Following and Clique filters');
  perform pg_temp.ok((select pages from analytics.home_mix_daily) = 1, 'the suggestion share counts the all view only');
  raise notice 'PASS: ux13 home suggestions: mixing adds at most 1 in 5 (counted after the Clique block, never inside it), keeps every relationship row in order, interest matches only, labelled, at most 2 per creator, a new creator in each 3, every exclusion honoured, only relationship rows served';
end $$;

-- ===========================================================================
-- 3. Cold start, popular, sensitive topics.
do $$
declare
  b jsonb;
  s jsonb;
  n_int integer;
begin
  b := pg_temp.home('12');
  s := pg_temp.sugg(b);
  perform pg_temp.ok(jsonb_array_length(pg_temp.rel(b)) = 0 and jsonb_array_length(s) between 8 and 20, 'N (follows nobody): a page of suggestions: ' || jsonb_array_length(s));
  perform pg_temp.ok(s -> 0 ->> 'divider' = 'Picked for you'
                     and (select count(*) from jsonb_array_elements(s) e where e ->> 'divider' is not null) = 1, 'one "Picked for you" divider, first');
  n_int := (select count(*) from jsonb_array_elements(s) e where e ->> 'suggestion_reason' = 'interest');
  perform pg_temp.ok(n_int > 0 and (select bool_and(e ->> 'suggestion_reason' = 'interest') from jsonb_array_elements(s) with ordinality x(e, o) where o <= n_int),
                     'interest matches first, then popular');
  perform pg_temp.ok((select bool_and(e ->> 'suggestion_label' = 'Suggested for you · because you like Sports') from jsonb_array_elements(s) e where e ->> 'suggestion_reason' = 'interest'),
                     'interest label names the member''s interest');
  perform pg_temp.ok((select bool_and(e ->> 'suggestion_label' = 'Popular on Splitpost · suggested while you find people to follow') from jsonb_array_elements(s) e where e ->> 'suggestion_reason' = 'popular')
                     and exists (select 1 from jsonb_array_elements(s) e where e ->> 'suggestion_reason' = 'popular'), 'popular posts labelled');
  perform pg_temp.ok((select max(c) from (select count(*) c from unnest(pg_temp.authors(s)) au group by au) x) <= 2, 'cold start: at most 2 per creator, popular included');
  perform pg_temp.ok(not (pg_temp.u('08') = any (pg_temp.authors(s))) and not (pg_temp.u('14') = any (pg_temp.authors(s))), 'never sample or official accounts');
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(s) e where (e ->> 'id')::uuid in (pg_temp.u('c6'), pg_temp.u('c7'), pg_temp.u('c8'))),
                     'never hidden, reported or older than 7 days');
  -- Faith without consent: never matched (H''s prayer post can only be a popular one), never named.
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(s) e where e ->> 'suggestion_label' ~ '(Prayer|Faith)'), 'a sensitive topic is never named');
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(s) e where e ->> 'id' = pg_temp.u('9b')::text and e ->> 'suggestion_reason' = 'interest'),
                     'without consent a sensitive area is not used');
  -- Nor is a post on a sensitive topic ever a popular suggestion (the page has room, so it is not crowded out).
  perform pg_temp.ok(jsonb_array_length(s) < 20 and not (pg_temp.u('9b') = any (array(select (e ->> 'id')::uuid from jsonb_array_elements(s) e))),
                     'without consent: H''s prayer post is not suggested at all, not even as popular');
  perform pg_temp.ok(not (pg_temp.u('13') = any (pg_temp.authors(s))), 'H (only sensitive posts) is not among the popular suggestions');
  update social.member_interest_nodes set consented_at = now() where member_id = pg_temp.u('12') and node_id = 'int.faith';
  s := pg_temp.sugg(pg_temp.home('12'));
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(s) e where e ->> 'id' = pg_temp.u('9b')::text and e ->> 'suggestion_reason' = 'interest'
                                                                       and e ->> 'suggestion_label' = 'Suggested for you · based on your interests'),
                     'with consent: matched, with a neutral label: ' || s::text);
  -- N follows W (3 posts): relationship rows first, then "More from your interests", never W's posts again.
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('12'), pg_temp.u('06'), now() - interval '1 day');
  b := pg_temp.home('12');
  s := pg_temp.sugg(b);
  perform pg_temp.ok(jsonb_array_length(pg_temp.rel(b)) = 3 and pg_temp.rel(b) = pg_temp.feed('12'), 'W''s posts are relationship rows, first');
  perform pg_temp.ok((select bool_and(coalesce((e ->> 'is_suggestion')::boolean, false)) from jsonb_array_elements(b) with ordinality x(e, o) where o > 3)
                     and s -> 0 ->> 'divider' = 'More from your interests', 'then suggestions under "More from your interests"');
  perform pg_temp.ok(jsonb_array_length(b) <= 20 and not (pg_temp.u('06') = any (pg_temp.authors(s))), 'up to one page; a followed creator is never suggested');
  raise notice 'PASS: ux13 home suggestions: cold start shows relationship rows first, then up to a page of interest matches and popular posts under the divider, at most 2 per creator, sensitive areas only with consent and never named';
end $$;

-- ===========================================================================
-- 4. Member controls: suggestions off, Show fewer.
do $$
declare
  r jsonb;
begin
  insert into social.member_interest_settings (member_id, suggestions_on) values (pg_temp.u('02'), false);
  perform pg_temp.ok(jsonb_array_length(pg_temp.sugg(pg_temp.home('02'))) = 0, 'suggestions off: none');
  update social.member_interest_settings set suggestions_on = true where member_id = pg_temp.u('02');
  perform pg_temp.ok(jsonb_array_length(pg_temp.sugg(pg_temp.home('02'))) = 3, 'suggestions on again');

  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_home_show_fewer(''top.nothing'')')) ~ 'invalid_topic', 'an unknown topic is refused');
  r := pg_temp.q('02', 'select public.app_home_show_fewer(''top.football'')');
  perform pg_temp.ok(r ->> 'topic' = 'top.football', 'Show fewer works: ' || r::text);
  perform pg_temp.ok((select snoozed_until between now() + interval '29 days' and now() + interval '31 days' from social.member_topic_snoozes
                      where member_id = pg_temp.u('02') and node_id = 'top.football'), 'snoozed for 30 days, for M only');
  perform pg_temp.ok(jsonb_array_length(pg_temp.sugg(pg_temp.home('02'))) = 0, 'no football suggestion while snoozed');
  update social.member_topic_snoozes set snoozed_until = now() - interval '1 second' where member_id = pg_temp.u('02');
  perform pg_temp.ok(jsonb_array_length(pg_temp.sugg(pg_temp.home('02'))) = 3, 'back after 30 days');
  -- An interest snoozes all its topics.
  perform pg_temp.q('02', 'select public.app_home_show_fewer(''int.sports'')');
  perform pg_temp.ok(jsonb_array_length(pg_temp.sugg(pg_temp.home('02'))) = 0, 'snoozing an interest covers its topics');
  delete from social.member_topic_snoozes where member_id = pg_temp.u('02');
  insert into social.content_actions (member_id, action) select pg_temp.u('02'), 'home_fewer' from generate_series(1, 60);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_home_show_fewer(''top.football'')')) ~ 'rate_limited', 'rate limited');
  perform pg_temp.ok(pg_temp.q('02', 'select to_jsonb(count(*)) from social.member_topic_snoozes') ? 'error', 'members cannot read the snoozes');
  perform pg_temp.ok(pg_temp.err(pg_temp.q(null, 'select public.app_home_show_fewer(''top.football'')')) is not null, 'visitors refused');
  raise notice 'PASS: ux13 home suggestions: the member''s suggestions_on false stops them; Show fewer snoozes a topic (or an interest''s topics) for 30 days, for the member only, rate limited, unknown topics refused';
end $$;

-- ===========================================================================
-- 5. Coverage protection and reactivation.
do $$
declare
  a jsonb;
  r jsonb;
begin
  perform pg_temp.ok(ops.home_coverage_check(pg_temp.u('02'), array[pg_temp.u('a1'), pg_temp.u('a2')], array[pg_temp.u('a1'), pg_temp.u('a2')]),
                     'the same rows in the same order pass');
  perform pg_temp.ok(ops.feature_on('ux13_home_suggestions') and not exists (select 1 from ops.home_alerts), 'nothing acted');
  -- A crafted page: two relationship rows swapped.
  perform pg_temp.ok(not ops.home_coverage_check(pg_temp.u('02'), array[pg_temp.u('a1'), pg_temp.u('a2')], array[pg_temp.u('a2'), pg_temp.u('a1')]),
                     'a reordered page fails');
  perform pg_temp.ok(not ops.feature_on('ux13_home_suggestions'), 'suggestions switched off in the same transaction');
  perform pg_temp.ok(exists (select 1 from ops.feature_switch_events where feature = 'ux13_home_suggestions' and not enabled
                             and changed_by = 'system:ux13-home-protection' and reason ~ '^Automatic suspension \(coverage\)'), 'with history and a system actor');
  perform pg_temp.ok(exists (select 1 from ops.home_alerts where kind = 'coverage' and suspended and (detail ->> 'expected')::int = 2), 'and a founder alert (counts only)');
  -- Home still returns every relationship row.
  a := pg_temp.feed('02');
  perform pg_temp.ok((select jsonb_agg(e - pg_temp.s5_columns()) from jsonb_array_elements(pg_temp.home('02')) e) = a, 'Home keeps every relationship row');
  r := pg_temp.q('01', 'select public.app_founder_home_recommendations()');
  perform pg_temp.ok((r ->> 'suspended')::boolean and r -> 'suspension' ->> 'kind' = 'coverage' and r -> 'suspension' ->> 'reason' ~ 'coverage'
                     and r -> 'coverage' ->> 'status' = 'displacement_detected', 'the founder sees the suspension and its reason: ' || r::text);
  -- A missing row fails too (and alerts even with the switch already off).
  perform pg_temp.ok(not ops.home_coverage_check(pg_temp.u('02'), array[pg_temp.u('a1'), pg_temp.u('a2')], array[pg_temp.u('a1')]), 'a missing row fails');
  perform pg_temp.ok((select count(*) from ops.home_alerts where kind = 'coverage') = 2 and (select count(*) from ops.home_alerts where suspended) = 1, 'second alert, no second switch change');
  -- Reactivation is the founder's switch function.
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select jsonb_build_object(''ok'', true) from public.app_founder_set_switch(''ux13_home_suggestions'', true, ''fixed'') x')) is not null, 'a member cannot turn it back on');
  perform pg_temp.q('01', 'select jsonb_build_object(''ok'', true) from public.app_founder_set_switch(''ux13_home_suggestions'', true, ''Cause fixed, founder approves reactivation'') x');
  r := pg_temp.q('01', 'select public.app_founder_home_recommendations()');
  perform pg_temp.ok(ops.feature_on('ux13_home_suggestions') and not (r ->> 'suspended')::boolean and r -> 'coverage' ->> 'status' = 'ok', 'the founder turned it back on: ' || r::text);
  raise notice 'PASS: ux13 home suggestions: a displaced or reordered relationship row suspends suggestions in the same transaction (system actor, history, founder alert with counts), Home keeps every relationship row, and only the founder turns them back on';
end $$;

-- ===========================================================================
-- 6. Fail-safe.
do $$
declare
  r jsonb;
begin
  update analytics.home_measure_runs set ran_at = now() - interval '25 hours';
  perform pg_temp.ok(jsonb_array_length(pg_temp.sugg(pg_temp.home('02'))) = 0, 'no suggestions while measurement is unhealthy');
  perform pg_temp.ok(pg_temp.rel(pg_temp.home('02')) = pg_temp.feed('02'), 'Home is the relationship rows');
  r := ops.home_daily_check();
  perform pg_temp.ok((r ->> 'failsafe_acted')::boolean and not ops.feature_on('ux13_home_suggestions'), 'the daily check switched suggestions off: ' || r::text);
  perform pg_temp.ok(exists (select 1 from ops.feature_switch_events where feature = 'ux13_home_suggestions' and not enabled
                             and changed_by = 'system:ux13-home-protection' and reason ~ 'failsafe')
                     and exists (select 1 from ops.home_alerts where kind = 'failsafe' and suspended), 'with history and an alert');
  r := ops.home_daily_check();
  perform pg_temp.ok(not (r ->> 'failsafe_acted')::boolean and (select count(*) from ops.home_alerts where kind = 'failsafe') = 1, 'nothing more while already off');
  r := pg_temp.q('01', 'select public.app_founder_home_recommendations()');
  perform pg_temp.ok((r ->> 'suspended')::boolean and r -> 'suspension' ->> 'kind' = 'failsafe' and r -> 'last_check' ->> 'measure_healthy' = 'false',
                     'the founder sees the last fail-safe check: ' || r::text);
  update analytics.home_measure_runs set ran_at = now();
  perform pg_temp.q('01', 'select jsonb_build_object(''ok'', true) from public.app_founder_set_switch(''ux13_home_suggestions'', true, ''Measurement restored'') x');
  raise notice 'PASS: ux13 home suggestions: without a healthy measurement no suggestion is added, and the daily check suspends them with history and an alert';
end $$;

-- ===========================================================================
-- 7. Reach: real statistics, the before-and-after view, insufficient data below 1,000 active members.
do $$
declare
  r jsonb;
  st analytics.home_reach_states;
  d date := (now() at time zone 'America/Toronto')::date;
begin
  -- R's 10-day-old post: M follows R, was active on Home in its window (measurement started before it) and viewed it.
  insert into analytics.home_loads (member_id, day) values
    (pg_temp.u('02'), ((now() - interval '12 days') at time zone 'America/Toronto')::date),
    (pg_temp.u('02'), ((now() - interval '9 days') at time zone 'America/Toronto')::date)
  on conflict do nothing;
  insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('02'), pg_temp.u('9a'), now() - interval '9 days', 'visible');
  -- AC-10-3: the official account O follows R, was active and viewed the post; M follows the sample creator X, whose
  -- 10-day-old post M was active for and viewed. Neither pair counts.
  insert into social.follows (follower_id, creator_id, followed_at) values
    (pg_temp.u('14'), pg_temp.u('03'), now() - interval '30 days'), (pg_temp.u('02'), pg_temp.u('08'), now() - interval '30 days');
  insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('9c'), pg_temp.u('08'), 'X, ten days ago.', now() - interval '10 days');
  insert into analytics.home_loads (member_id, day) values (pg_temp.u('14'), ((now() - interval '9 days') at time zone 'America/Toronto')::date)
  on conflict do nothing;
  insert into social.post_views (viewer_id, post_id, viewed_at, basis) values
    (pg_temp.u('14'), pg_temp.u('9a'), now() - interval '9 days', 'visible'), (pg_temp.u('02'), pg_temp.u('9c'), now() - interval '9 days', 'visible');
  perform pg_temp.ok((select count(*) from analytics.home_reach_pairs(d - 14, d - 8)) = 1
                     and not exists (select 1 from analytics.home_reach_pairs(d - 14, d - 8) x where x.follower_id = pg_temp.u('14') or x.author_id = pg_temp.u('08')),
                     'AC-10-3: the reach pairs leave out the official account and sample creators');
  perform analytics.home_reach_collect(d);
  perform pg_temp.ok((select sum(pairs) from analytics.home_reach_daily where day = d) = 1 and (select sum(viewed) from analytics.home_reach_daily where day = d) = 1
                     and (select count(*) from analytics.home_reach_daily where day = d) = 2, 'the day''s statistics: one eligible pair, viewed, in two groups');
  -- Good statistics on every count but members: still insufficient data, and nothing acts.
  insert into analytics.home_reach_daily (day, grp, pairs, viewed, followers, active_followers, creators, sum_n2, sum_y2, sum_ny, completeness) values
    (d - 40, 'treatment', 5000, 2000, 1000, 1000, 30, 25000, 10000, 10000, 1),
    (d - 40, 'comparison', 3000, 1800, 200, 200, 30, 45000, 27000, 27000, 1);
  perform pg_temp.ok(analytics.home_reach_evaluate(d - 40) = 'insufficient_data', 'below 1,000 active members: insufficient data');
  select * into st from analytics.home_reach_states where day = d - 40;
  perform pg_temp.ok(st.short ? 'active_members' and (st.short -> 'active_members' ->> 'need')::int = 1000 and not st.acted
                     and ops.feature_on('ux13_home_suggestions') and not exists (select 1 from ops.home_alerts where kind like 'reach%'),
                     'shown with what is short; nothing acts: ' || st.short::text);
  -- The before-and-after view: M's reach in the baseline week (before the first activation) and since.
  r := pg_temp.q('01', 'select public.app_founder_home_recommendations()');
  perform pg_temp.ok(r -> 'before_after' -> 'members' @> jsonb_build_array(jsonb_build_object('member', pg_temp.u('02'), 'baseline_eligible', 1, 'baseline_viewed', 1)),
                     'the before-and-after view: ' || (r -> 'before_after')::text);
  perform pg_temp.ok(r -> 'reach' -> 0 ->> 'state' = 'insufficient_data', 'the founder sees the reach state');
  raise notice 'PASS: ux13 reach: the daily statistics come from eligible follower-post pairs (numbers only); below 1,000 active members the state is insufficient data, listing what is short, and nothing acts; the before-and-after view per member';
end $$;

-- ===========================================================================
-- 8. Reach states with 1,000 active members (synthetic statistics).
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-d16' || lpad(to_hex(g), 9, '0'))::uuid, 'ux13s5-reach-' || g || '@example.test', now(), '{}'
from generate_series(1, 1000) g;
reset role;
insert into analytics.home_loads (member_id, day)
select ('00000000-0000-4000-8000-d16' || lpad(to_hex(g), 9, '0'))::uuid, (now() at time zone 'America/Toronto')::date - k
from generate_series(1, 1000) g, generate_series(0, 20) k;

create function pg_temp.day_stats(d date, rt numeric, rc numeric, kc integer) returns void language sql as $$
  -- Each follower has n eligible pairs and viewed all (a share r of followers) or none: the most clustered case.
  delete from analytics.home_reach_daily where day = d;
  insert into analytics.home_reach_daily (day, grp, pairs, viewed, followers, active_followers, creators, sum_n2, sum_y2, sum_ny, completeness)
  values (d, 'treatment', 5000, (5000 * rt)::bigint, 1000, 1000, 30, 1000 * 25, 1000 * rt * 25, 1000 * rt * 25, 1),
         (d, 'comparison', kc * (3000 / kc), (kc * (3000 / kc) * rc)::bigint, kc, kc, 30,
          kc * (3000 / kc)::numeric ^ 2, kc * rc * (3000 / kc)::numeric ^ 2, kc * rc * (3000 / kc)::numeric ^ 2, 1);
$$;
do $$
declare
  d date := (now() at time zone 'America/Toronto')::date;
  k integer;
  st analytics.home_reach_states;
begin
  -- Six days of minimums met: still insufficient (7 consecutive days needed).
  for k in reverse 11 .. 6 loop
    perform pg_temp.day_stats(d - k, 0.6, 0.6, 200);
    perform pg_temp.ok(analytics.home_reach_evaluate(d - k) = 'insufficient_data', 'fewer than 7 days met: insufficient, day ' || k);
  end loop;
  select * into st from analytics.home_reach_states where day = d - 6;
  perform pg_temp.ok(st.short ? 'consecutive_days' and st.met_days = 6 and not (st.short ? 'active_members'), 'only the consecutive days are short: ' || st.short::text);
  perform pg_temp.day_stats(d - 5, 0.6, 0.6, 200);
  perform pg_temp.ok(analytics.home_reach_evaluate(d - 5) = 'normal', 'day 7: normal');
  perform pg_temp.day_stats(d - 4, 0.55, 0.6, 200);
  perform pg_temp.ok(analytics.home_reach_evaluate(d - 4) = 'warning', 'a decline above 5%: warning');
  perform pg_temp.ok(exists (select 1 from ops.home_alerts where kind = 'reach_warning' and not suspended), 'a warning alerts the founder, no suspension');
  -- A 12% decline in noisy data (100 comparison followers): above 10% but not confirmed, so a warning.
  perform pg_temp.day_stats(d - 3, 0.44, 0.5, 100);
  perform pg_temp.ok(analytics.home_reach_evaluate(d - 3) = 'warning', 'an unconfirmed decline above 10% stays a warning');
  select * into st from analytics.home_reach_states where day = d - 3;
  perform pg_temp.ok(st.decline > 0.10 and st.upper_ratio >= 1 and not st.confirmed_signal, 'its upper bound is not below 1: ' || to_jsonb(st)::text);
  -- A confirmed decline of a third: two days are a warning, the third suspends.
  perform pg_temp.day_stats(d - 2, 0.4, 0.6, 200);
  perform pg_temp.ok(analytics.home_reach_evaluate(d - 2) = 'warning', 'confirmed day 1: warning');
  perform pg_temp.day_stats(d - 1, 0.4, 0.6, 200);
  perform pg_temp.ok(analytics.home_reach_evaluate(d - 1) = 'warning', 'confirmed day 2: warning');
  perform pg_temp.ok(ops.feature_on('ux13_home_suggestions'), 'still on after two days');
  perform pg_temp.day_stats(d, 0.4, 0.6, 200);
  perform pg_temp.ok(analytics.home_reach_evaluate(d) = 'confirmed_deterioration', 'confirmed day 3: confirmed deterioration');
  select * into st from analytics.home_reach_states where day = d;
  perform pg_temp.ok(st.confirmed_signal and st.upper_ratio < 1 and st.decline > 0.3 and st.acted and st.active_members >= 1000, 'acted: ' || to_jsonb(st)::text);
  perform pg_temp.ok(not ops.feature_on('ux13_home_suggestions')
                     and exists (select 1 from ops.feature_switch_events where feature = 'ux13_home_suggestions' and not enabled
                                 and changed_by = 'system:ux13-home-protection' and reason ~ 'reach_confirmed')
                     and exists (select 1 from ops.home_alerts where kind = 'reach_confirmed' and suspended), 'suspended with history and an alert');
  -- From 1,000 active members the comparison group is held back from suggestions.
  perform pg_temp.ok(ops.home_in_comparison(x) = ops.home_comparison_bucket(x)
                     and (select count(*) filter (where ops.home_comparison_bucket(('00000000-0000-4000-8000-d16' || lpad(to_hex(g), 9, '0'))::uuid))
                          from generate_series(1, 1000) g) between 60 and 140, 'a 10% comparison group is held back')
  from (select pg_temp.u('02') x) y;
  raise notice 'PASS: ux13 reach: at 1,000 active members and every minimum met 7 days in a row: normal, warning (5%% and an unconfirmed 12%%), and confirmed deterioration only after 3 confirmed days, which suspends suggestions with history and an alert; the comparison group is held back';
end $$;

-- ===========================================================================
-- 8b. The measures (AC-10-1 to AC-10-3).
do $$
declare
  r jsonb;
  pts bigint;
  expected bigint;
begin
  -- Active members are genuine members only: a test account active every day does not count.
  perform ops.grant_member_access(pg_temp.u('12'), 'tester', 'ux13s5-test');
  insert into analytics.home_loads (member_id, day)
  select pg_temp.u('12'), (now() at time zone 'America/Toronto')::date - k from generate_series(0, 20) k on conflict do nothing;
  perform analytics.home_reach_evaluate((now() at time zone 'America/Toronto')::date - 7);
  perform pg_temp.ok((select active_members from analytics.home_reach_states where day = (now() at time zone 'America/Toronto')::date - 7) = 1000,
                     'AC-10-3: active members leave out test accounts');
  -- Suggestion share: never counted for a sample, synthetic, test or official account.
  perform pg_temp.ok(not ops.home_mix_record(pg_temp.u('14'), 'all', 5, 1, 0) and not ops.home_mix_record(pg_temp.u('08'), 'all', 5, 1, 0)
                     and not ops.home_mix_record(pg_temp.u('12'), 'all', 5, 1, 0) and ops.home_mix_record(pg_temp.u('02'), 'all', 0, 0, 0),
                     'AC-10-3: the suggestion share leaves out sample, test and official accounts');
  -- Follows by source: a Follow on a suggestion records 'suggestion', and no point or reward follows from it.
  select count(*) into pts from sim.points_ledger;
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select to_jsonb(public.app_follow(%L, ''suggestion''))', pg_temp.u('06')))) is null,
                     'a member follows from a suggestion');
  perform pg_temp.ok(exists (select 1 from social.follow_events where follower_id = pg_temp.u('02') and creator_id = pg_temp.u('06')
                             and action = 'followed' and source = 'suggestion'), 'the follow records the source suggestion');
  perform pg_temp.ok((select count(*) from sim.points_ledger) = pts, 'no point or reward comes from the source');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select to_jsonb(public.app_follow(%L, ''nowhere''))', pg_temp.u('07')))) ~ 'invalid_request',
                     'an unknown source is still refused');
  -- A follow by the official account and one of the sample creator are left out.
  insert into social.follow_events (follower_id, creator_id, action, source) values
    (pg_temp.u('14'), pg_temp.u('05'), 'followed', 'suggestion'), (pg_temp.u('02'), pg_temp.u('08'), 'followed', 'suggestion');
  -- Topic and tag taps: from a genuine member, one of each; the official account's tag tap is left out.
  delete from analytics.events where name = 'topic_page_viewed';
  perform ops.topic_page_record(pg_temp.u('02'), 'top.football', 'topic', false, 'tag');
  perform ops.topic_page_record(pg_temp.u('02'), 'top.football', 'topic', false, null);
  perform ops.topic_page_record(pg_temp.u('14'), 'top.football', 'topic', false, 'tag');
  -- Topics per post: R's a2 carries three topics; X's and O's labelled posts are left out.
  perform pg_temp.label('a2', 'top.recipes'); perform pg_temp.label('a2', 'top.football'); perform pg_temp.label('a2', 'top.prayer');
  select count(*) into expected from social.posts p
  where p.deleted_at is null and p.hidden_at is null and p.created_at > now() - interval '28 days'
    and p.author_id not in (pg_temp.u('08'), pg_temp.u('14'), pg_temp.u('12'));
  r := pg_temp.q('01', 'select public.app_founder_home_recommendations()') -> 'measures';
  perform pg_temp.ok((r ->> 'days')::int = 28 and r -> 'topic_taps' = '{"topic": 1, "tag": 1}'::jsonb, 'topic and tag taps apart: ' || r::text);
  perform pg_temp.ok((r -> 'follows_by_source' ->> 'suggestion')::int = 1, 'follows by source, the suggestion follow alone counted: ' || (r -> 'follows_by_source')::text);
  perform pg_temp.ok((r -> 'suggestion_share' ->> 'interest')::int >= 3 and (r -> 'suggestion_share' ->> 'relationship')::int >= 13
                     and (r -> 'suggestion_share' ->> 'share')::numeric > 0 and (r -> 'suggestion_share' ->> 'share')::numeric < 1, 'suggestion share: ' || (r -> 'suggestion_share')::text);
  perform pg_temp.ok((r -> 'topics_per_post' ->> '3')::int = 1
                     and (select sum(v::bigint) from jsonb_each_text(r -> 'topics_per_post') x(k, v)) = expected,
                     format('topics per post (genuine creators only, %s posts): %s', expected, r -> 'topics_per_post'));
  perform pg_temp.ok(not has_function_privilege('authenticated', 'ops.home_measures_report(integer)', 'execute')
                     and not has_function_privilege('authenticated', 'ops.post_topic_counts(integer)', 'execute')
                     and not has_function_privilege('authenticated', 'ops.home_mix_record(uuid, text, integer, integer, integer)', 'execute')
                     and pg_temp.q('02', 'select to_jsonb(count(*)) from analytics.home_mix_daily') ? 'error', 'the measures are server only and closed to members');
  raise notice 'PASS: ux13 measures: suggestion share per all-view page, topic and tag taps apart, follows by source with the suggestion source (no points), topics per post, on the founder read; sample, synthetic, test and official activity left out of every measure, the reach pairs and active members';
end $$;

-- ===========================================================================
-- 9. Founder only, closed tables, grants.
do $$
begin
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_founder_home_recommendations()')) is not null, 'a member cannot read the founder status');
  perform pg_temp.ok(pg_temp.err(pg_temp.q(null, 'select public.app_founder_home_recommendations()')) is not null, 'nor a visitor');
  perform pg_temp.ok(pg_temp.q('02', 'select to_jsonb(count(*)) from ops.home_alerts') ? 'error'
                     and pg_temp.q('02', 'select to_jsonb(count(*)) from ops.home_daily_checks') ? 'error'
                     and pg_temp.q('02', 'select to_jsonb(count(*)) from analytics.home_reach_daily') ? 'error'
                     and pg_temp.q('02', 'select to_jsonb(count(*)) from analytics.home_reach_states') ? 'error', 'members cannot read the records');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select to_jsonb(count(*)) from ops.home_suggest(%L, ''all'', ''{}'', 20, null, null)', pg_temp.u('02')))) is not null
                     and pg_temp.err(pg_temp.q('02', format('select to_jsonb(ops.home_coverage_check(%L, ''{}'', ''{}''))', pg_temp.u('02')))) is not null
                     and pg_temp.err(pg_temp.q('02', 'select ops.home_daily_check()')) is not null, 'members cannot call the server functions');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.app_home_show_fewer(text)', 'execute')
                     and has_function_privilege('authenticated', 'public.app_home_show_fewer(text)', 'execute')
                     and has_function_privilege('authenticated', 'public.app_home_page(text, timestamptz, uuid, integer)', 'execute')
                     and not has_function_privilege('anon', 'public.app_home_page(text, timestamptz, uuid, integer)', 'execute')
                     and obj_description('public.app_home_page(text, timestamptz, uuid, integer)'::regprocedure, 'pg_proc') ~ '20270126100000', 'grants and comment kept');
  raise notice 'PASS: ux13 home suggestions: the founder status is founder only; members and visitors reach no record or server function';
end $$;

rollback;
