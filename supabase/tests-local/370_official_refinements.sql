-- TEST ONLY (throwaway databases). SP-UX-004 acceptance refinements to the
-- official account (20261227000000), as real signed-in accounts calling the
-- same functions the app calls. Runs after 360_official_account.sql, which
-- set up the official account (...0ff1c1a10001) with the setup as it is now.
--
--   F = ...f001 founder   M = ...a001 ordinary member who chose Pets ads
--   C = ...c001 creator (a member)
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ff1ce27' || n)::uuid, 'or-' || n || '@example.test', now(), '{}'
from unnest(array['f001', 'a001', 'c001']) n;
reset role;
update public.profiles p set username = 'or_' || n, display_name = 'Or ' || upper(n)
from unnest(array['f001', 'a001', 'c001']) n
where p.id = ('00000000-0000-4000-8000-0ff1ce27' || n)::uuid;
update ops.member_launch_settings set founder_user_id = '00000000-0000-4000-8000-0ff1ce27f001' where id;
select ops.grant_member_access('00000000-0000-4000-8000-0ff1ce27f001', 'founder', 'or-test');
select ops.grant_member_access('00000000-0000-4000-8000-0ff1ce27a001', 'fan', 'or-test');
select ops.grant_member_access('00000000-0000-4000-8000-0ff1ce27c001', 'creator', 'or-test');

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ff1ce27' || n)::uuid $$;
grant execute on function pg_temp.g(text) to authenticated, anon;
-- Runs q as account n (signed in); returns its jsonb result or {"error": message}.
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ff1ce27' || n || '","role":"authenticated"}', true);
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

do $$
begin
  if social.official_id() is null then
    raise exception 'FAIL: official refinements: 360_official_account.sql did not leave an official account to test';
  end if;
end $$;

-- An official post and a member's post.
insert into social.posts (id, author_id, body) values (pg_temp.g('9001'), social.official_id(), 'An official announcement');
insert into social.posts (id, author_id, body) values (pg_temp.g('9002'), pg_temp.g('c001'), 'A post by a member creator');

-- ---------------------------------------------------------------------------
-- 1. No content ad on an official post; members' posts still get one.
-- The Pets campaign from 360_ads_multi_category.sql, alone and live; M chose Pets.
create temporary table or_paused as select id from ads.campaigns where status = 'active';
update ads.campaigns set status = 'paused' where id in (select id from or_paused);
update ads.campaigns set status = 'active' where id = '00000000-0000-4000-8000-ecec00007001';
insert into ads.preferences (member_id, category) values (pg_temp.g('a001'), 'pets');
do $$
declare r jsonb;
begin
  r := pg_temp.call('a001', format('select to_jsonb(x) from public.app_ad_for(''content'', %L) x', pg_temp.g('9001')));
  if r is not null then raise exception 'FAIL: a content ad was served on an official post: %', r; end if;
  if exists (select 1 from ads.impressions i where i.member_id = pg_temp.g('a001') or i.creator_id = social.official_id()) then
    raise exception 'FAIL: a served ad was recorded for an official post';
  end if;
  r := pg_temp.call('a001', format('select to_jsonb(x) from public.app_ad_for(''content'', %L) x', pg_temp.g('9002')));
  if pg_temp.err(r) is not null or r ->> 'impression_id' is null then raise exception 'FAIL: no content ad on a member''s post: %', r; end if;
  if (select i.creator_id from ads.impressions i where i.id = (r ->> 'impression_id')::uuid) <> pg_temp.g('c001') then
    raise exception 'FAIL: the ad on a member''s post was not recorded for its creator';
  end if;
  raise notice 'PASS: official refinements: an ordinary member gets no content ad on an official post (nothing recorded) and still gets one on a member''s post';
end $$;
update ads.campaigns set status = 'paused' where id = '00000000-0000-4000-8000-ecec00007001';
update ads.campaigns set status = 'active' where id in (select id from or_paused);

-- ---------------------------------------------------------------------------
-- 2. Simulated revenue never names the official account as its creator.
begin;
do $$
declare r jsonb; v_month date := (date_trunc('month', current_date) - interval '1 month')::date;
begin
  r := pg_temp.call('f001', format($q$select to_jsonb(public.app_founder_record_sim_revenue(%L, 'content_ad', %L, %L, 500, 'Official post'))$q$,
                                   v_month, social.official_id(), pg_temp.g('9001')));
  if pg_temp.err(r) is distinct from 'official_not_a_creator' then raise exception 'FAIL: the founder could record revenue for the official account: %', r; end if;
  begin
    insert into sim.revenue_entries (month, kind, creator_id, net_cents, note, recorded_by)
    values (v_month, 'content_ad', social.official_id(), 100, 'direct', 'test');
    raise exception 'FAIL: simulated revenue naming the official account was stored';
  exception when others then
    if sqlerrm <> 'official_not_a_creator' or sqlstate <> 'P0001' then raise exception 'FAIL: a direct entry failed with "%" (%)', sqlerrm, sqlstate; end if;
  end;
  if exists (select 1 from sim.revenue_entries e where e.creator_id = social.official_id()) then
    raise exception 'FAIL: simulated revenue names the official account';
  end if;
  -- Members' revenue and Splitpost's feed revenue are recorded as before.
  r := pg_temp.call('f001', format($q$select to_jsonb(public.app_founder_record_sim_revenue(%L, 'content_ad', %L, %L, 500, 'Member post'))$q$,
                                   v_month, pg_temp.g('c001'), pg_temp.g('9002')));
  if pg_temp.err(r) is not null then raise exception 'FAIL: revenue for a member creator was refused: %', r; end if;
  r := pg_temp.call('f001', format($q$select to_jsonb(public.app_founder_record_sim_revenue(%L, 'feed_ad', null, null, 300, 'Feed'))$q$, v_month));
  if pg_temp.err(r) is not null then raise exception 'FAIL: feed revenue was refused: %', r; end if;
  raise notice 'PASS: official refinements: recording simulated revenue with the official account as creator is refused (the founder''s entry and a direct insert); members'' and feed revenue are recorded as before';
end $$;
rollback;

-- ---------------------------------------------------------------------------
-- 3. Setup sets the bio and link in bio (not first-time setup), owner only.
begin;
do $$
declare d record;
begin
  select * into d from social.profile_details where user_id = social.official_id();
  if d.bio is distinct from 'Don''t just post. Get your split. Discover. Connect. Create. Contribute. Earn.' or d.website is distinct from 'https://splitpost.ca' then
    raise exception 'FAIL: setup did not set the official bio and link: % / %', d.bio, d.website;
  end if;
  if d.onboarded_at is not null then raise exception 'FAIL: setup marked first-time setup done for the official account'; end if;
  -- A rerun puts them back.
  update social.profile_details set bio = 'Something else', website = null where user_id = social.official_id();
  perform ops.setup_official_account(social.official_id(), 'founder');
  select * into d from social.profile_details where user_id = social.official_id();
  if d.bio is distinct from 'Don''t just post. Get your split. Discover. Connect. Create. Contribute. Earn.' or d.website is distinct from 'https://splitpost.ca'
     or d.onboarded_at is not null then
    raise exception 'FAIL: a setup rerun did not restore the bio and link';
  end if;
  if pg_temp.err(pg_temp.call('a001', format($q$select to_jsonb(ops.setup_official_account(%L, 'me'))$q$, pg_temp.g('a001')))) is null then
    raise exception 'FAIL: a member could run the official setup';
  end if;
  raise notice 'PASS: official refinements: setup sets the official bio and link in bio without marking first-time setup done, a rerun restores them, and it stays owner only';
end $$;
rollback;

-- ---------------------------------------------------------------------------
-- 4. The migration gives an official account that is already set up the same
-- details (as on staging): with no details row at all, the migration is run
-- again here (inside a transaction that is rolled back).
begin;
delete from social.profile_details where user_id = (select user_id from social.official_account);
\i supabase/migrations/20261227000000_official_refinements.sql
do $$
declare d record;
begin
  select * into d from social.profile_details where user_id = social.official_id();
  if not found or d.bio is distinct from 'Don''t just post. Get your split. Discover. Connect. Create. Contribute. Earn.' or d.website is distinct from 'https://splitpost.ca'
     or d.onboarded_at is not null then
    raise exception 'FAIL: the migration did not give the existing official account its bio and link';
  end if;
  if (select count(*) from social.official_account) <> 1 or (select count(*) from social.profile_details where user_id = social.official_id()) <> 1 then
    raise exception 'FAIL: the migration made a second official account or details row';
  end if;
  raise notice 'PASS: official refinements: the migration gives the official account that is already set up its bio and link in bio, once, without a rerun of setup';
end $$;
rollback;

-- ---------------------------------------------------------------------------
-- 5. An ordinary member sees them on the official profile, through the same
-- functions the app reads any profile with.
do $$
declare r jsonb;
begin
  r := pg_temp.call('a001', format('select to_jsonb(x) from public.app_member_details(%L) x', social.official_id()));
  if r ->> 'bio' is distinct from 'Don''t just post. Get your split. Discover. Connect. Create. Contribute. Earn.' then
    raise exception 'FAIL: a member does not see the official bio: %', r;
  end if;
  r := pg_temp.call('a001', format('select to_jsonb(public.app_member_website(%L))', social.official_id()));
  if r #>> '{}' is distinct from 'https://splitpost.ca' then raise exception 'FAIL: a member does not see the official link in bio: %', r; end if;
  raise notice 'PASS: official refinements: an ordinary member sees the official bio and link in bio on its profile';
end $$;

-- ---------------------------------------------------------------------------
-- 6. Members still can't take a name that reads as Splitpost (unchanged).
do $$
declare n text;
begin
  foreach n in array array['Splitpost', 'Splitpost Team', 'Spl1t P0st'] loop
    if pg_temp.err(pg_temp.call('a001', format('select to_jsonb(public.app_set_profile(''or_a001'', %L))', n))) is distinct from 'display_name_reserved' then
      raise exception 'FAIL: a member could set the display name %', n;
    end if;
  end loop;
  if (select display_name from public.profiles where id = pg_temp.g('a001')) <> 'Or A001' then raise exception 'FAIL: a refused name changed the profile'; end if;
  raise notice 'PASS: official refinements: members still can''t set a display name containing Splitpost';
end $$;
