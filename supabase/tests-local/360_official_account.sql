-- TEST ONLY (throwaway databases). The official Splitpost account and
-- official platform distribution (20261225000000), as real signed-in
-- accounts calling the same functions the app calls.
--
--   F = ...f001 founder        O = ...0001 the account made official
--   M = ...a001 new member, referred by R = ...a002
--   C = ...a003 creator        X = ...a004 member who tries to impersonate
--   Y = ...a005 creator        A = ...b001 account with activity
--   B = ...b002 pilot member   U = ...b003 unconfirmed account
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ff1c1a1' || n)::uuid, 'oa-' || n || '@example.test', case when n = 'b003' then null else now() end, '{}'
from unnest(array['f001', '0001', 'a001', 'a002', 'a003', 'a004', 'a005', 'b001', 'b002', 'b003']) n;
reset role;
update public.profiles p set username = 'oa_' || n, display_name = 'Oa ' || upper(n)
from unnest(array['f001', '0001', 'a001', 'a002', 'a003', 'a004', 'a005', 'b001', 'b002']) n
where p.id = ('00000000-0000-4000-8000-0ff1c1a1' || n)::uuid;
update ops.member_launch_settings set founder_user_id = '00000000-0000-4000-8000-0ff1c1a1f001' where id;
select ops.grant_member_access('00000000-0000-4000-8000-0ff1c1a1f001', 'founder', 'oa-test');
select ops.grant_member_access(('00000000-0000-4000-8000-0ff1c1a1' || n)::uuid, 'fan', 'oa-test') from unnest(array['a001', 'a002', 'a004', 'b002']) n;
select ops.grant_member_access(('00000000-0000-4000-8000-0ff1c1a1' || n)::uuid, 'creator', 'oa-test') from unnest(array['a003', 'a005']) n;

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ff1c1a1' || n)::uuid $$;
grant execute on function pg_temp.g(text) to authenticated, anon;
-- Runs q as account n (signed in); returns its jsonb result or {"error": message}.
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ff1c1a1' || n || '","role":"authenticated"}', true);
  set local role authenticated;
  execute q into r;
  reset role;
  return r;
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated;
create function pg_temp.err(r jsonb) returns text language sql immutable as $$ select r ->> 'error' $$;
create function pg_temp.slot(n text) returns jsonb language sql as $$
  select pg_temp.call(n, 'select coalesce(jsonb_agg(jsonb_build_object(''id'', x.id, ''kind'', x.official_kind) order by x.ord), ''[]'') from (select f.*, row_number() over () as ord from public.app_official_feed() f) x') $$;
create function pg_temp.ledger() returns bigint language sql as $$ select count(*) from sim.points_ledger $$;

-- C has a post; A (not a member) has activity.
insert into social.posts (id, author_id, body) values (pg_temp.g('c0c0'), pg_temp.g('a003'), 'A post by C about budget cooking');
insert into social.posts (id, author_id, body) values (pg_temp.g('c0c1'), pg_temp.g('b001'), 'A post by A');
-- M joined through R's referral link (the referral waits for M's first genuine follow).
insert into ops.registrations (user_id, kind, referrer_id, cohort, account_created_at) values (pg_temp.g('a001'), 'referral', pg_temp.g('a002'), 'fan', now());

-- ---------------------------------------------------------------------------
-- 1. Before setup: nothing happens, nothing is visible.
do $$
declare r jsonb;
begin
  if pg_temp.call('a004', 'select coalesce(jsonb_agg(x), ''[]'') from public.app_official_account() x') <> '[]' then raise exception 'FAIL: an official account was shown before setup'; end if;
  if pg_temp.slot('a004') <> '[]' then raise exception 'FAIL: official items were shown before setup'; end if;
  r := pg_temp.call('f001', 'select public.app_founder_official_status()');
  if (r ->> 'set_up')::boolean is not false then raise exception 'FAIL: status said set up before setup: %', r; end if;
  if pg_temp.err(pg_temp.call('f001', $q$select public.app_founder_official_publish('Hello', gen_random_uuid())$q$)) is distinct from 'official_not_set_up' then
    raise exception 'FAIL: publishing before setup was not refused';
  end if;
  raise notice 'PASS: official: before setup there is no official account, no slot and no publishing';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Setup is owner only and refuses unsuitable accounts.
do $$
declare got text;
begin
  foreach got in array array['authenticated', 'service_role', 'anon'] loop
    begin
      execute format('set local role %I', got);
      perform ops.setup_official_account(pg_temp.g('0001'), 'founder');
      raise exception 'FAIL: % could run the official account setup', got;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
  reset role;
  foreach got in array array['b002:is or was a pilot member', 'b001:already has activity', 'b003:no confirmed account', 'ffff:no confirmed account'] loop
    begin
      perform ops.setup_official_account(pg_temp.g(split_part(got, ':', 1)), 'founder');
      raise exception 'FAIL: setup accepted %', got;
    exception when others then
      if sqlerrm !~ split_part(got, ':', 2) then raise exception 'FAIL: setup for % failed with "%"', got, sqlerrm; end if;
    end;
  end loop;
  begin
    perform ops.setup_official_account(pg_temp.g('0001'), 'founder@example.test');
    raise exception 'FAIL: setup accepted an email address as the actor';
  exception when others then
    if sqlerrm !~ 'no email address' then raise exception 'FAIL: email actor failed with "%"', sqlerrm; end if;
  end;
  if exists (select 1 from social.official_account) then raise exception 'FAIL: a refused setup left a record'; end if;
  raise notice 'PASS: official: setup is owner only (members, the service role and visitors are refused) and refuses members, accounts with activity, unconfirmed accounts and email labels';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Setup: the account, its name, the welcome post, recorded; once.
do $$
declare v_welcome uuid; v_again uuid;
begin
  v_welcome := ops.setup_official_account(pg_temp.g('0001'), 'founder');
  if (select user_id from social.official_account) <> pg_temp.g('0001') then raise exception 'FAIL: the official record was not written'; end if;
  if (select username || '|' || display_name from public.profiles where id = pg_temp.g('0001')) <> 'splitpost|Splitpost' then raise exception 'FAIL: the official name was not set'; end if;
  if (select kind from social.official_posts where post_id = v_welcome) <> 'welcome' then raise exception 'FAIL: no welcome post'; end if;
  if (select body from social.posts where id = v_welcome) !~ 'Discover: Find valuable content and people who share your interests\.'
     or (select body from social.posts where id = v_welcome) !~ 'Connect: Build meaningful relationships through following and your Clique\.'
     or (select body from social.posts where id = v_welcome) !~ 'Create: Share your knowledge, creativity and experiences\.'
     or (select body from social.posts where id = v_welcome) !~ 'Contribute: Help others grow through meaningful engagement, sharing and genuine referrals\.'
     or (select body from social.posts where id = v_welcome) !~ 'Earn: Understand how eligible contributions, qualification, review and rewards allocation work together\.' then
    raise exception 'FAIL: the welcome post does not carry the five founder-approved principles';
  end if;
  if (select array_agg(action order by id) from ops.official_actions) <> array['published', 'account_set_up'] then raise exception 'FAIL: setup was not recorded'; end if;
  v_again := ops.setup_official_account(pg_temp.g('0001'), 'founder');
  if v_again <> v_welcome or (select count(*) from social.official_posts) <> 1 then raise exception 'FAIL: a second setup made a second welcome post'; end if;
  if (select action from ops.official_actions order by id desc limit 1) <> 'account_refreshed' then raise exception 'FAIL: the rerun was not recorded'; end if;
  begin
    perform ops.setup_official_account(pg_temp.g('b001'), 'founder');
    raise exception 'FAIL: a second official account was accepted';
  exception when others then
    if sqlerrm !~ 'different account is already the official account' then raise exception 'FAIL: a second account failed with "%"', sqlerrm; end if;
  end;
  raise notice 'PASS: official: setup names the account @splitpost "Splitpost", publishes the welcome post with the five principles once, records each run and allows one official account';
end $$;

-- ---------------------------------------------------------------------------
-- 4. Nobody else can obtain the designation or pose as it.
do $$
declare n text; r jsonb;
begin
  foreach n in array array['splitpost', 'splitpost_official', 'official_splitpost', 'spl1tp0st', 'the_splitpost_team'] loop
    if pg_temp.err(pg_temp.call('a004', format('select to_jsonb(public.app_set_profile(%L, ''Oa A004''))', n))) is distinct from 'username_reserved' then
      raise exception 'FAIL: a member could take the username %', n;
    end if;
  end loop;
  foreach n in array array['Splitpost', 'SPLIT POST', 'Spl1t Post Team', 'splitpost official'] loop
    if pg_temp.err(pg_temp.call('a004', format('select to_jsonb(public.app_set_profile(''oa_a004'', %L))', n))) is distinct from 'display_name_reserved' then
      raise exception 'FAIL: a member could take the display name %', n;
    end if;
  end loop;
  r := pg_temp.call('a004', $q$select to_jsonb(public.app_set_profile('oa_a004', 'Post Split Fan'))$q$);
  if pg_temp.err(r) is not null or (select display_name from public.profiles where id = pg_temp.g('a004')) <> 'Post Split Fan' then
    raise exception 'FAIL: an ordinary display name was refused: %', r;
  end if;
  -- The record and the membership can't be reached.
  if pg_temp.err(pg_temp.call('a004', 'select to_jsonb(count(*)) from social.official_account')) !~ 'permission denied' then raise exception 'FAIL: a member read the official record'; end if;
  if pg_temp.err(pg_temp.call('a004', $q$update social.official_account set user_id = auth.uid() returning to_jsonb(user_id)$q$)) !~ 'permission denied' then raise exception 'FAIL: a member wrote the official record'; end if;
  begin
    perform ops.grant_member_access(pg_temp.g('0001'), 'fan', 'oa-test');
    raise exception 'FAIL: the official account was given a membership';
  exception when others then
    if sqlerrm !~ 'never a pilot member' then raise exception 'FAIL: granting the official account failed with "%"', sqlerrm; end if;
  end;
  -- Signed in as the official account, every member function refuses: publishing is founder only.
  if pg_temp.err(pg_temp.call('0001', 'select coalesce(jsonb_agg(x), ''[]'') from public.app_me() x')) is distinct from 'no_pilot_access'
     or pg_temp.err(pg_temp.call('0001', $q$select to_jsonb(public.app_create_post('As the official account', gen_random_uuid()))$q$)) is distinct from 'no_pilot_access' then
    raise exception 'FAIL: the official account could use member functions';
  end if;
  raise notice 'PASS: official: names that read as splitpost are refused for members, the record and a membership are out of reach, and the official account itself can''t use the app';
end $$;

-- ---------------------------------------------------------------------------
-- 5. Before anyone onboards: the organic figures, qualification and points.
create temporary table oa_before as
select pg_temp.call('f001', 'select public.app_founder_overview()') - 'generated_at' - 'official' as overview,
       pg_temp.call('f001', 'select public.app_founder_activation()') as activation,
       pg_temp.call('f001', 'select public.app_founder_progression_report()') as scorecard,
       (select jsonb_object_agg(n || ':' || a, sim.goal_values(pg_temp.g(n), a))
        from unnest(array['a001', 'a002', 'a003', 'a005']) n, unnest(array['consumer', 'creator']) a) as goals,
       pg_temp.ledger() as ledger;
grant select on oa_before to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Onboarding: the automatic follow and the welcome post.
do $$
declare r jsonb;
begin
  foreach r in array array['"a001"', '"a002"', '"a003"', '"a005"']::jsonb[] loop
    if pg_temp.err(pg_temp.call(r #>> '{}', $q$select to_jsonb(public.app_set_profile_details('fan', null, null, null))$q$)) is not null then
      raise exception 'FAIL: % could not finish first-time setup', r;
    end if;
  end loop;
  if (select count(*) from social.follows where creator_id = pg_temp.g('0001')) <> 4
     or (select count(*) from social.official_auto_follows) <> 4
     or (select count(*) from social.follow_events where creator_id = pg_temp.g('0001') and action = 'followed') <> 4 then
    raise exception 'FAIL: finishing setup did not follow the official account once each';
  end if;
  r := pg_temp.slot('a001');
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'kind' <> 'welcome' then raise exception 'FAIL: M''s Home slot is not the welcome post: %', r; end if;
  -- A second save of details changes nothing.
  perform pg_temp.call('a001', $q$select to_jsonb(public.app_set_profile_details('fan', 'Hello', null, null))$q$);
  if (select count(*) from social.official_deliveries where member_id = pg_temp.g('a001')) <> 1 or (select count(*) from social.follow_events where follower_id = pg_temp.g('a001')) <> 1 then
    raise exception 'FAIL: saving details again followed or delivered again';
  end if;
  -- A row written by moderation (not the member's own setup) follows nobody.
  insert into social.profile_details (user_id, hidden_at, onboarded_at) values (pg_temp.g('a004'), null, now());
  if exists (select 1 from social.follows where follower_id = pg_temp.g('a004')) then raise exception 'FAIL: a row written by someone else followed for the member'; end if;
  -- The automatic follow qualified no referral and awarded nothing.
  if pg_temp.ledger() <> (select ledger from oa_before) then raise exception 'FAIL: the automatic follow wrote to the points ledger'; end if;
  raise notice 'PASS: official: finishing first-time setup follows the official account once (recorded as automatic) and delivers the welcome post, which is the first item on Home; no points, no referral';
end $$;

-- ---------------------------------------------------------------------------
-- 7. Interactions with official posts move nothing organic.
do $$
declare
  v_welcome uuid := (select post_id from social.official_posts where kind = 'welcome');
  n text;
  b oa_before%rowtype;
  now_goals jsonb;
begin
  select * into b from oa_before;
  foreach n in array array['a001', 'a002', 'a003', 'a005'] loop
    perform pg_temp.call(n, format('select to_jsonb(public.app_like(%L))', v_welcome));
    perform pg_temp.call(n, format('select to_jsonb(public.app_add_comment(%L, %L, gen_random_uuid()))', v_welcome,
      'Thank you, this is a really helpful explanation of how Splitpost works for new members.'));
    perform pg_temp.call(n, format('select to_jsonb(public.app_save(%L))', v_welcome));
    perform pg_temp.call(n, format('select to_jsonb(public.app_repost(%L))', v_welcome));
    perform pg_temp.call(n, format('select to_jsonb(public.app_record_share(%L, ''copy_link''))', v_welcome));
    perform pg_temp.call(n, format('select to_jsonb(public.app_note_open(%L))', v_welcome));
  end loop;
  if (select count(*) from social.saves where post_id = v_welcome) <> 4 or (select count(*) from social.comments where post_id = v_welcome) <> 4
     or (select count(*) from social.shares where post_id = v_welcome) <> 4 or (select count(*) from social.reposts where post_id = v_welcome) <> 4 then
    raise exception 'FAIL: the interactions with the welcome post did not all happen';
  end if;
end $$;
-- Measured in a later transaction, so this week's figures include the interactions above.
do $$
declare
  b oa_before%rowtype;
  now_goals jsonb;
begin
  select * into b from oa_before;
  if pg_temp.ledger() <> b.ledger then raise exception 'FAIL: following, liking, commenting on, saving, reposting or sharing official posts awarded Connection Points'; end if;
  select jsonb_object_agg(x.nm || ':' || y.au, sim.goal_values(pg_temp.g(x.nm), y.au)) into now_goals
  from unnest(array['a001', 'a002', 'a003', 'a005']) x(nm), unnest(array['consumer', 'creator']) y(au);
  if now_goals <> b.goals then raise exception 'FAIL: sim.goal_values moved: before % after %', b.goals, now_goals; end if;
  if pg_temp.call('f001', 'select public.app_founder_overview()') - 'generated_at' - 'official' <> b.overview then
    raise exception 'FAIL: the founder overview''s organic figures moved: before % after %', b.overview, pg_temp.call('f001', 'select public.app_founder_overview()') - 'generated_at' - 'official';
  end if;
  if pg_temp.call('f001', 'select public.app_founder_activation()') <> b.activation then raise exception 'FAIL: activation moved'; end if;
  if pg_temp.call('f001', 'select public.app_founder_progression_report()') <> b.scorecard then raise exception 'FAIL: the progression scorecard moved'; end if;
  if (select count(*) from ops.connections(now() - interval '1 day', now() + interval '1 day') c where pg_temp.g('0001') in (c.consumer, c.creator)) <> 0 then
    raise exception 'FAIL: the official account is part of a North Star connection';
  end if;
  if (pg_temp.call('f001', 'select public.app_founder_overview()') -> 'official' ->> 'followers')::int <> 4 then raise exception 'FAIL: the official figures are not reported apart'; end if;
  raise notice 'PASS: official: following, liking, commenting on, saving, reposting, sharing and opening official posts award no Connection Points and leave qualification (sim.goal_values), the North Star, the founder overview''s organic figures, activation and the scorecard unchanged; official figures are reported apart';
end $$;

-- The same actions on a creator's post still count (the exclusion is not blanket).
do $$
declare b bigint := pg_temp.ledger();
begin
  perform pg_temp.call('a001', format('select to_jsonb(public.app_save(%L))', pg_temp.g('c0c0')));
  if not exists (select 1 from sim.points_ledger where member_id = pg_temp.g('a001') and action = 'save' and creator_id = pg_temp.g('a003')) then
    raise exception 'FAIL: saving a creator''s post no longer awards points';
  end if;
  -- M's first genuine follow qualifies R's referral, as before.
  perform pg_temp.call('a001', format('select to_jsonb(public.app_follow(%L, ''profile''))', pg_temp.g('a003')));
  if not exists (select 1 from sim.points_ledger where member_id = pg_temp.g('a002') and action = 'qualified_referral' and source_key = 'referral:' || pg_temp.g('a001')) then
    raise exception 'FAIL: the referred member''s first genuine follow did not qualify the referral';
  end if;
  raise notice 'PASS: official: a save of a creator''s post still awards points, and the referred member''s first genuine follow (not the automatic one) qualifies the referral';
end $$;

-- ---------------------------------------------------------------------------
-- 8. Home stays organic; the official account is no creator.
do $$
declare r jsonb;
begin
  r := pg_temp.call('a001', 'select coalesce(jsonb_agg(x.author_id), ''[]'') from public.app_feed_items_page(null, null, 50, ''all'') x');
  if r ? (pg_temp.g('0001')::text) or not r ? (pg_temp.g('a003')::text) then raise exception 'FAIL: Home is not the organic feed: %', r; end if;
  r := pg_temp.call('a002', 'select coalesce(jsonb_agg(x.author_id), ''[]'') from public.app_feed_items_page(null, null, 50, ''all'') x');
  if r ? (pg_temp.g('0001')::text) then raise exception 'FAIL: a repost of an official post reached Home'; end if;
  if pg_temp.err(pg_temp.call('a001', format('select to_jsonb(public.app_clique_add(%L))', pg_temp.g('0001')))) is distinct from 'official_not_a_creator' then
    raise exception 'FAIL: the official account could be added to a Clique';
  end if;
  if pg_temp.err(pg_temp.call('a001', format('select to_jsonb(public.app_record_support_intent(%L, ''usd_3''))', pg_temp.g('0001')))) is distinct from 'official_not_a_creator' then
    raise exception 'FAIL: a Support Intent for the official account was recorded';
  end if;
  r := pg_temp.call('a001', 'select coalesce(jsonb_agg(x), ''[]'') from public.app_official_account() x');
  if r -> 0 ->> 'username' <> 'splitpost' or r -> 0 ->> 'display_name' <> 'Splitpost' then raise exception 'FAIL: the official account was not shown to a member: %', r; end if;
  raise notice 'PASS: official: Home (followed and reposted) never carries official posts, the official account can''t be in a Clique or supported, and members see it for the badge';
end $$;

-- ---------------------------------------------------------------------------
-- 9. Founder publishing: approved audiences only, counts, recorded.
do $$
declare r jsonb; v_all uuid; v_creators uuid; a text;
begin
  if pg_temp.err(pg_temp.call('a001', $q$select public.app_founder_official_publish('Hi', gen_random_uuid())$q$)) is distinct from 'not_founder'
     or pg_temp.err(pg_temp.call('a001', 'select public.app_founder_official_status()')) is distinct from 'not_founder'
     or pg_temp.err(pg_temp.call('a001', $q$select to_jsonb(public.app_founder_official_audience_count('{}'))$q$)) is distinct from 'not_founder' then
    raise exception 'FAIL: a member could publish as or read the official account';
  end if;
  foreach a in array array['{"interests": ["food"]}', '{"cohorts": ["vip"]}', '{"cohorts": []}', '{"religion": "x"}', '{"topics": ["money"]}',
                           '{"engaged_with": "x"}', '{"min_member_days": -1}', '{"min_member_days": 10, "max_member_days": 5}', '{"onboarding": "yes"}', '[]'] loop
    if pg_temp.err(pg_temp.call('f001', format('select public.app_founder_official_publish(''Hi'', gen_random_uuid(), %L)', a))) is distinct from 'invalid_audience'
       or pg_temp.err(pg_temp.call('f001', format('select to_jsonb(public.app_founder_official_audience_count(%L))', a))) is distinct from 'invalid_audience' then
      raise exception 'FAIL: the audience % was accepted', a;
    end if;
  end loop;
  -- Counts: the four members who follow the official account (the founder and X don't).
  if pg_temp.call('f001', $q$select to_jsonb(public.app_founder_official_audience_count('{}'))$q$) <> '4'
     or pg_temp.call('f001', $q$select to_jsonb(public.app_founder_official_audience_count('{"cohorts": ["creator"]}'))$q$) <> '2'
     or pg_temp.call('f001', $q$select to_jsonb(public.app_founder_official_audience_count('{"onboarding": "incomplete"}'))$q$) <> '0'
     or pg_temp.call('f001', $q$select to_jsonb(public.app_founder_official_audience_count('{"min_member_days": 1}'))$q$) <> '0'
     or pg_temp.call('f001', $q$select to_jsonb(public.app_founder_official_audience_count('{"max_member_days": 30, "onboarding": "complete", "cohorts": ["fan", "creator"]}'))$q$) <> '4' then
    raise exception 'FAIL: the audience counts are wrong';
  end if;
  r := pg_temp.call('f001', $q$select public.app_founder_official_publish('Splitpost update: Discover now has topics.', '00000000-0000-4000-8000-0ff1c1a1e001', '{}')$q$);
  v_all := (r ->> 'post_id')::uuid;
  if (r ->> 'recipients')::int <> 4 then raise exception 'FAIL: publishing to everyone reached %', r; end if;
  -- A retry of the same request is the same post.
  r := pg_temp.call('f001', $q$select public.app_founder_official_publish('Splitpost update: Discover now has topics.', '00000000-0000-4000-8000-0ff1c1a1e001', '{}')$q$);
  if (r ->> 'post_id')::uuid <> v_all or (select count(*) from social.official_posts where kind = 'announcement') <> 1 then raise exception 'FAIL: a retry published twice'; end if;
  -- (One transaction here: make the first delivery a minute older, as it would be.)
  update social.official_deliveries set delivered_at = now() - interval '1 minute' where post_id = v_all;
  r := pg_temp.call('f001', $q$select public.app_founder_official_publish('For creators: posting topics are live.', gen_random_uuid(), '{"cohorts": ["creator"]}')$q$);
  v_creators := (r ->> 'post_id')::uuid;
  if (r ->> 'recipients')::int <> 2 then raise exception 'FAIL: the creator audience reached %', r; end if;
  if (select author_id from social.posts where id = v_creators) <> pg_temp.g('0001') then raise exception 'FAIL: the post is not by the official account'; end if;
  -- Each member's slot: the welcome first, then their deliveries, newest first.
  r := pg_temp.slot('a003');
  if jsonb_array_length(r) <> 3 or r -> 0 ->> 'kind' <> 'welcome' or (r -> 1 ->> 'id')::uuid <> v_creators or (r -> 2 ->> 'id')::uuid <> v_all then
    raise exception 'FAIL: C''s slot is %', r;
  end if;
  r := pg_temp.slot('a001');
  if jsonb_array_length(r) <> 2 or (r -> 1 ->> 'id')::uuid <> v_all then raise exception 'FAIL: M (a fan) got the creators'' post or lost the general one: %', r; end if;
  if (select array_agg(action order by id) from ops.official_actions where actor_id = pg_temp.g('f001')) <> array['published', 'published']
     or (select recipients from ops.official_actions where post_id = v_creators) <> 2
     or (select audience from ops.official_actions where post_id = v_creators) <> '{"cohorts": ["creator"]}' then
    raise exception 'FAIL: publishing was not recorded with the founder, audience and count';
  end if;
  if exists (select 1 from ops.official_actions where audience::text ~ 'interest|topic|religion') then raise exception 'FAIL: a sensitive criterion was recorded'; end if;
  raise notice 'PASS: official: only the founder publishes as the official account, only by cohort, membership age and onboarding (anything else refused), each delivery once, recorded with the audience and recipient count';
end $$;

-- Photos through the existing pipeline: the founder's own stored upload only.
create temporary table oa_media as select photos_enabled, photo_storage_cap_bytes from ops.media_settings where id;
update ops.media_settings set photos_enabled = true, photo_storage_cap_bytes = coalesce(photo_storage_cap_bytes, 1000000000) where id;
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at)
values (pg_temp.g('d001'), pg_temp.g('f001'), 'photo', pg_temp.g('f001') || '/' || pg_temp.g('d001') || '.jpg', pg_temp.g('f001') || '/' || pg_temp.g('d001') || '-feed.jpg', 'stored', 800, 600, 1000, 500, now()),
       (pg_temp.g('d002'), pg_temp.g('a001'), 'photo', pg_temp.g('a001') || '/' || pg_temp.g('d002') || '.jpg', pg_temp.g('a001') || '/' || pg_temp.g('d002') || '-feed.jpg', 'stored', 800, 600, 1000, 500, now());
do $$
declare r jsonb;
begin
  r := pg_temp.call('f001', format('select public.app_founder_official_publish(%L, gen_random_uuid(), ''{}'', %L, %L)', 'A look at the new Home.', pg_temp.g('d002'), 'Home'));
  if pg_temp.err(r) is distinct from 'upload_not_ready' then raise exception 'FAIL: a member''s upload was published as official: %', r; end if;
  r := pg_temp.call('f001', format('select public.app_founder_official_publish(%L, gen_random_uuid(), ''{}'', %L, %L)', 'A look at the new Home.', pg_temp.g('d001'), 'The new Home'));
  if pg_temp.err(r) is not null then raise exception 'FAIL: the founder''s photo could not be published: %', r; end if;
  if (select media_kind from social.posts where id = (r ->> 'post_id')::uuid) <> 'photo'
     or (select status from social.media_uploads where id = pg_temp.g('d001')) <> 'published'
     or (select media_kind from ops.official_actions where post_id = (r ->> 'post_id')::uuid) <> 'photo' then
    raise exception 'FAIL: the official photo post is incomplete';
  end if;
  r := pg_temp.call('a001', format('select coalesce(jsonb_agg(x), ''[]'') from public.app_post_photos(array[%L]::uuid[]) x', r ->> 'post_id'));
  if jsonb_array_length(r) <> 1 then raise exception 'FAIL: members can''t load the official photo: %', r; end if;
  raise notice 'PASS: official: photos use the existing upload pipeline (the founder''s own stored upload; a member''s is refused) and load like any post photo';
end $$;
update ops.media_settings s set photos_enabled = m.photos_enabled, photo_storage_cap_bytes = m.photo_storage_cap_bytes from oa_media m where s.id;

-- ---------------------------------------------------------------------------
-- 10. Edit and withdraw (founder only, recorded); dismiss; the 14-day rule.
do $$
declare
  v_all uuid := (select o.post_id from social.official_posts o join social.posts s on s.id = o.post_id where s.client_request_id = '00000000-0000-4000-8000-0ff1c1a1e001');
  v_creators uuid := (select post_id from social.official_posts where audience = '{"cohorts": ["creator"]}');
  v_welcome uuid := (select post_id from social.official_posts where kind = 'welcome');
  r jsonb;
begin
  if pg_temp.err(pg_temp.call('a001', format('select to_jsonb(public.app_edit_post(%L, ''Hacked'', null))', v_all))) is distinct from 'not_found'
     or pg_temp.err(pg_temp.call('a001', format('select to_jsonb(public.app_founder_official_edit(%L, ''Hacked''))', v_all))) is distinct from 'not_founder'
     or pg_temp.err(pg_temp.call('a001', format('select to_jsonb(public.app_founder_official_withdraw(%L, ''no reason''))', v_all))) is distinct from 'not_founder'
     or pg_temp.err(pg_temp.call('a001', format('select to_jsonb(public.app_delete_post(%L))', v_all))) is null then
    raise exception 'FAIL: a member could edit, withdraw or delete an official post';
  end if;
  if pg_temp.err(pg_temp.call('f001', format('select to_jsonb(public.app_founder_official_edit(%L, ''Splitpost update: Discover now has topics and search.''))', v_all))) is not null then
    raise exception 'FAIL: the founder could not edit';
  end if;
  if (select body from social.posts where id = v_all) <> 'Splitpost update: Discover now has topics and search.'
     or not exists (select 1 from social.post_edits where post_id = v_all and editor_id = pg_temp.g('f001') and previous_body = 'Splitpost update: Discover now has topics.')
     or not exists (select 1 from ops.official_actions where action = 'edited' and post_id = v_all and actor_id = pg_temp.g('f001')) then
    raise exception 'FAIL: the edit was not applied, kept or recorded';
  end if;
  if pg_temp.err(pg_temp.call('f001', format('select to_jsonb(public.app_founder_official_withdraw(%L, '''') )', v_creators))) is distinct from 'invalid_request' then
    raise exception 'FAIL: a withdrawal without a reason was accepted';
  end if;
  perform pg_temp.call('f001', format('select to_jsonb(public.app_founder_official_withdraw(%L, ''Sent too early''))', v_creators));
  if (select deleted_at from social.posts where id = v_creators) is null or (select withdrawn_at from social.official_posts where post_id = v_creators) is null
     or not exists (select 1 from ops.official_actions where action = 'withdrawn' and post_id = v_creators and reason = 'Sent too early') then
    raise exception 'FAIL: the withdrawal was not applied or recorded';
  end if;
  if pg_temp.slot('a003') @> jsonb_build_array(jsonb_build_object('id', v_creators)) then raise exception 'FAIL: a withdrawn post stayed in a slot'; end if;
  -- Dismissing removes it from the member's own slot only.
  perform pg_temp.call('a003', format('select to_jsonb(public.app_official_dismiss(%L))', v_welcome));
  if pg_temp.slot('a003') @> jsonb_build_array(jsonb_build_object('kind', 'welcome')) then raise exception 'FAIL: a dismissed welcome stayed'; end if;
  if not pg_temp.slot('a005') @> jsonb_build_array(jsonb_build_object('kind', 'welcome')) then raise exception 'FAIL: dismissing removed it for someone else'; end if;
  -- The welcome rule: at the top for 14 days from delivery, then on the profile only.
  update social.official_deliveries set delivered_at = now() - interval '15 days' where member_id = pg_temp.g('a005') and post_id = v_welcome;
  if pg_temp.slot('a005') @> jsonb_build_array(jsonb_build_object('kind', 'welcome')) then raise exception 'FAIL: the welcome stayed after 14 days'; end if;
  r := pg_temp.call('a005', 'select coalesce(jsonb_agg(x.id), ''[]'') from public.app_member_posts_page(pg_temp.g(''0001''), null, null, 50) x');
  if not r ? (v_welcome::text) then raise exception 'FAIL: the welcome post is not on the official profile: %', r; end if;
  raise notice 'PASS: official: only the founder edits (kept and recorded) or withdraws (with a reason, recorded) official posts; members dismiss items from their own slot; the welcome leaves the top after 14 days and stays on the profile';
end $$;

-- ---------------------------------------------------------------------------
-- 11. Unfollow, report and block work as for anyone.
do $$
declare v_all uuid := (select o.post_id from social.official_posts o join social.posts s on s.id = o.post_id where s.client_request_id = '00000000-0000-4000-8000-0ff1c1a1e001'); r jsonb;
begin
  perform pg_temp.call('a005', format('select to_jsonb(public.app_unfollow(%L))', pg_temp.g('0001')));
  if exists (select 1 from social.follows where follower_id = pg_temp.g('a005') and creator_id = pg_temp.g('0001')) then raise exception 'FAIL: unfollowing the official account did not work'; end if;
  if pg_temp.slot('a005') <> '[]' then raise exception 'FAIL: official items stayed after unfollowing'; end if;
  if pg_temp.call('f001', $q$select to_jsonb(public.app_founder_official_audience_count('{}'))$q$) <> '3' then raise exception 'FAIL: an unfollowed member is still eligible'; end if;
  perform pg_temp.call('a005', format('select to_jsonb(public.app_follow(%L, ''profile''))', pg_temp.g('0001')));
  if not exists (select 1 from social.follows where follower_id = pg_temp.g('a005') and creator_id = pg_temp.g('0001')) then raise exception 'FAIL: following again did not work'; end if;
  r := pg_temp.call('a002', format('select to_jsonb(public.app_report(''post'', %L, ''spam'', null))', v_all));
  if pg_temp.err(r) is not null or not exists (select 1 from ops.content_reports where target_id = v_all) then
    raise exception 'FAIL: an official post could not be reported: %', r;
  end if;
  perform pg_temp.call('a002', format('select to_jsonb(public.app_block(%L))', pg_temp.g('0001')));
  if exists (select 1 from social.follows where follower_id = pg_temp.g('a002') and creator_id = pg_temp.g('0001'))
     or pg_temp.slot('a002') <> '[]'
     or pg_temp.call('a002', 'select coalesce(jsonb_agg(x), ''[]'') from public.app_official_account() x') <> '[]' then
    raise exception 'FAIL: blocking the official account did not hide it';
  end if;
  raise notice 'PASS: official: unfollowing opts out of official items (and following again works), official posts can be reported, and blocking the official account hides it';
end $$;

-- ---------------------------------------------------------------------------
-- 12. The founder sees counts, never who; the record is append-only;
--     visitors can call nothing.
do $$
declare r jsonb := pg_temp.call('f001', 'select public.app_founder_official_status()');
begin
  if (r ->> 'set_up')::boolean is not true or (r -> 'account' ->> 'username') <> 'splitpost' or jsonb_array_length(r -> 'posts') < 3 or jsonb_array_length(r -> 'actions') < 5 then
    raise exception 'FAIL: the status is incomplete: %', r;
  end if;
  if r::text ~ pg_temp.g('a001')::text or r::text ~ pg_temp.g('a003')::text or r::text ~ 'oa_a00' then raise exception 'FAIL: the status names members'; end if;
  begin
    update ops.official_actions set reason = 'changed';
    raise exception 'FAIL: the record of official actions could be changed';
  exception when others then
    if sqlerrm !~ 'append-only' then raise exception 'FAIL: changing the record failed with "%"', sqlerrm; end if;
  end;
  begin
    delete from ops.official_actions;
    raise exception 'FAIL: the record of official actions could be deleted';
  exception when others then
    if sqlerrm !~ 'append-only' then raise exception 'FAIL: deleting the record failed with "%"', sqlerrm; end if;
  end;
  raise notice 'PASS: official: the founder''s status is counts only, and the record of official actions is append-only';
end $$;

begin;
set local role anon;
do $$
declare f text;
begin
  foreach f in array array['select public.app_official_account()', 'select public.app_official_feed()', 'select public.app_official_dismiss(null)',
                           'select public.app_founder_official_status()', 'select public.app_founder_official_audience_count(''{}'')',
                           'select public.app_founder_official_publish(''x'', null)', 'select public.app_founder_official_edit(null, ''x'')',
                           'select public.app_founder_official_withdraw(null, ''xxx'')'] loop
    begin
      execute f;
      raise exception 'FAIL: a visitor could run %', f;
    exception when insufficient_privilege then null;
    end;
  end loop;
  raise notice 'PASS: official: visitors can call none of the official functions';
end $$;
rollback;
