-- TEST ONLY (throwaway databases). The audience follow source suppression
-- (20270115000000), through the real app_my_audience as the creator:
--   C = ...06101 a creator with 13 new follows: profile 6, post 3, comment 2,
--       discover 1, other 1 (followers ...6111 to ...6123)
--   D = ...06102 a creator with one new follow, via Discover (follower ...6111)
-- Everything runs in one transaction and is rolled back.
\set ON_ERROR_STOP on

begin;
set local role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-6106106' || lpad(n::text, 5, '0'))::uuid, 'aud-priv-' || n || '@example.test', now(), '{}'
from unnest(array[6101, 6102] || array(select g from generate_series(6111, 6123) g)) n;
reset role;
update public.profiles set username = 'aud_priv_c', display_name = 'Aud Priv C' where id = '00000000-0000-4000-8000-610610606101';
update public.profiles set username = 'aud_priv_d', display_name = 'Aud Priv D' where id = '00000000-0000-4000-8000-610610606102';
select ops.grant_member_access('00000000-0000-4000-8000-610610606101', 'creator', 'aud-priv-test');
select ops.grant_member_access('00000000-0000-4000-8000-610610606102', 'creator', 'aud-priv-test');
insert into ops.age_attestations (user_id, wording_version, source)
values ('00000000-0000-4000-8000-610610606101', 'adult-v1', 'test'), ('00000000-0000-4000-8000-610610606102', 'adult-v1', 'test')
on conflict do nothing;
insert into social.follow_events (follower_id, creator_id, action, source)
select ('00000000-0000-4000-8000-6106106' || lpad((6110 + g)::text, 5, '0'))::uuid, '00000000-0000-4000-8000-610610606101', 'followed',
       case when g <= 6 then 'profile' when g <= 9 then 'post' when g <= 11 then 'comment' when g = 12 then 'discover' else 'other' end
from generate_series(1, 13) g;
insert into social.follow_events (follower_id, creator_id, action, source)
values ('00000000-0000-4000-8000-610610606111', '00000000-0000-4000-8000-610610606102', 'followed', 'discover');

-- The configuration row: provisional, 5, function-only.
do $$
begin
  if (select row(value, status) from ops.privacy_thresholds where name = 'follow_source_minimum') is distinct from row(5, 'provisional'::text) then
    raise exception 'FAIL: the follow source minimum is not 5, provisional';
  end if;
  raise notice 'PASS: audience privacy: follow_source_minimum is 5 and provisional';
end $$;

create function pg_temp.sources_as(p_member uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_member, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select pg_catalog.jsonb_build_object('sources', a.follow_sources_28d, 'min', a.follow_source_minimum) into r from public.app_my_audience() a;
  execute 'reset role';
  return r;
end $$;

do $$
declare r jsonb;
begin
  r := pg_temp.sources_as('00000000-0000-4000-8000-610610606101');
  -- profile (6) is shown; post 3, comment 2, discover 1 and other 1 fold into other (7).
  if r <> '{"sources": {"profile": 6, "other": 7}, "min": 5}'::jsonb then
    raise exception 'FAIL: C''s follow sources: %', r;
  end if;
  raise notice 'PASS: audience privacy: small sources are folded into other; a source at the minimum is shown';
  r := pg_temp.sources_as('00000000-0000-4000-8000-610610606102');
  if r <> '{"sources": {}, "min": 5}'::jsonb then
    raise exception 'FAIL: one new follower revealed a channel: %', r;
  end if;
  raise notice 'PASS: audience privacy: one new follower via Discover is not shown at all (other below the minimum is left out)';
end $$;

-- A changed minimum is applied server side and returned to the app.
update ops.privacy_thresholds set value = 7, reason = 'test: a higher minimum' where name = 'follow_source_minimum';
do $$
declare r jsonb := pg_temp.sources_as('00000000-0000-4000-8000-610610606101');
begin
  -- profile 6 is now below 7: everything folds into other (13).
  if r <> '{"sources": {"other": 13}, "min": 7}'::jsonb then
    raise exception 'FAIL: the minimum of 7 was not applied: %', r;
  end if;
  raise notice 'PASS: audience privacy: the configured minimum is the one applied and returned';
end $$;

-- A missing row fails safe to 5.
delete from ops.privacy_thresholds where name = 'follow_source_minimum';
do $$
declare r jsonb := pg_temp.sources_as('00000000-0000-4000-8000-610610606101');
begin
  if r <> '{"sources": {"profile": 6, "other": 7}, "min": 5}'::jsonb then
    raise exception 'FAIL: without its row the minimum is not 5: %', r;
  end if;
  raise notice 'PASS: audience privacy: without its configuration row the minimum is 5';
end $$;

-- Members can neither read the configuration nor call the helper.
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-610610606101","role":"authenticated"}', true);
  execute 'set local role authenticated';
  begin
    perform 1 from ops.privacy_thresholds;
    raise exception 'FAIL: a member read ops.privacy_thresholds';
  exception when insufficient_privilege then null;
  end;
  begin
    perform ops.follow_source_minimum();
    raise exception 'FAIL: a member called ops.follow_source_minimum()';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  raise notice 'PASS: audience privacy: the configuration is function-only';
end $$;

rollback;
