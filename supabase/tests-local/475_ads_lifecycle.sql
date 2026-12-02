-- TEST ONLY (throwaway databases). SP-UX-002 UX-47 build B (20261231920000):
-- the founder-managed campaign lifecycle, the total delivery limit enforced
-- where ads are served, the edit lock on live campaigns, ended is final, and
-- the status change log (who, when, why), founder only.
--
--   F = ...ec01 founder   M1..M6 = ...ec11..ec16 members who chose the category
--   N = ...ec20 a member who is not the founder
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-feedad00' || n)::uuid, 'lc-' || n || '@example.test', now(), '{}'
from unnest(array['ec01', 'ec11', 'ec12', 'ec13', 'ec14', 'ec15', 'ec16', 'ec20']) n;
reset role;
update public.profiles p set username = 'lc_' || n, display_name = 'Lc ' || upper(n)
from unnest(array['ec01', 'ec11', 'ec12', 'ec13', 'ec14', 'ec15', 'ec16', 'ec20']) n
where p.id = ('00000000-0000-4000-8000-feedad00' || n)::uuid;
create temporary table lc_founder as select founder_user_id from ops.member_launch_settings where id;
update ops.member_launch_settings set founder_user_id = '00000000-0000-4000-8000-feedad00ec01' where id;
select ops.grant_member_access('00000000-0000-4000-8000-feedad00ec01', 'founder', 'lc-test');
select ops.grant_member_access(('00000000-0000-4000-8000-feedad00' || n)::uuid, 'fan', 'lc-test')
from unnest(array['ec11', 'ec12', 'ec13', 'ec14', 'ec15', 'ec16', 'ec20']) n;

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-feedad00' || n)::uuid $$;
create function pg_temp.c() returns uuid language sql stable as $$ select current_setting('lc.c')::uuid $$;
grant execute on function pg_temp.c() to authenticated, anon;
grant execute on function pg_temp.g(text) to authenticated, anon;
-- Runs one statement as a member and returns its text result, or 'ERR:<message>' (the role is undone either way).
create function pg_temp.as_(n text, q text) returns text language plpgsql as $$
declare v text;
begin
  begin
    perform set_config('request.jwt.claims', '{"sub":"' || pg_temp.g(n)::text || '","role":"authenticated"}', true);
    execute 'set local role authenticated';
    execute q into v;
    execute 'reset role';
    return coalesce(v, '');
  exception when others then
    execute 'reset role';
    return 'ERR:' || sqlerrm;
  end;
end $$;
create function pg_temp.serve(n text) returns uuid language plpgsql as $$
declare v text := pg_temp.as_(n, $q$select impression_id::text from public.app_ad_for('feed', null)$q$);
begin
  if v like 'ERR:%' then raise exception 'FAIL: serving % failed: %', n, v; end if;
  return nullif(v, '')::uuid;
end $$;
create function pg_temp.status(st text, why text) returns text language sql as $$
  select pg_temp.as_('ec01', format('select public.app_founder_set_campaign_status(%L, %L, %L)::text', pg_temp.c(), st, why)) $$;
create function pg_temp.save(p jsonb) returns text language sql as $$
  select pg_temp.as_('ec01', format('select public.app_founder_save_campaign(%L::jsonb)::text', p)) $$;
create function pg_temp.served() returns bigint language sql as $$ select count(*) from ads.impressions where campaign_id = pg_temp.c() $$;
create function pg_temp.campaign(extra jsonb) returns jsonb language sql as $$
  select jsonb_build_object('advertiser_id', pg_temp.g('ad01'), 'name', 'Lifecycle test', 'placement', 'feed', 'categories', jsonb_build_array('pets'),
                            'starts_on', current_date, 'ends_on', current_date + 30, 'daily_cap', 3, 'price_cents', 50000,
                            'headline', 'Good food for good dogs', 'body', 'Fresh dog food delivered weekly.', 'cta_label', 'Learn more',
                            'landing_url', 'https://lc.example/dogs', 'creative_kind', 'text') || extra $$;

-- No other live campaign competes for these members; ads on for the test (restored at the end).
create temporary table lc_paused as select id from ads.campaigns where status = 'active';
update ads.campaigns set status = 'paused' where id in (select id from lc_paused);
create temporary table lc_switch as select enabled from ops.feature_switches where feature = 'ads';
update ops.feature_switches set enabled = true where feature = 'ads';
insert into ads.advertisers (id, name, website, offering, problem_solved, desired_outcome, customer_needs, objective, conversion_action, categories, status)
values (pg_temp.g('ad01'), 'Lc Dog Food', 'https://lc.example', 'Dog food', 'Kibble is dull', 'Healthy dogs', 'Dog owners', 'sales', 'Subscribe', array['pets'], 'approved');
do $$
begin
  for i in 11..16 loop
    if pg_temp.as_('ec' || i, $q$select public.app_set_ad_preference('pets', 'chosen')::text$q$) like 'ERR:%' then
      raise exception 'FAIL: member ec% could not choose the category', i;
    end if;
  end loop;
end $$;

-- 1. Created as a draft with a delivery limit; the creation is logged; only the founder can save.
do $$
declare
  v text := pg_temp.save(pg_temp.campaign('{"delivery_limit": 3}'));
  e record;
begin
  if v like 'ERR:%' then raise exception 'FAIL: the founder could not save a campaign: %', v; end if;
  perform set_config('lc.c', v, false);
  if (select status || '/' || delivery_limit from ads.campaigns where id = pg_temp.c()) <> 'draft/3' then
    raise exception 'FAIL: a new campaign is not a draft with its limit';
  end if;
  select * into e from ads.campaign_status_events where campaign_id = pg_temp.c();
  if e.from_status is not null or e.to_status <> 'draft' or e.changed_by <> 'founder:' || pg_temp.g('ec01') or e.reason <> 'Created as a draft' then
    raise exception 'FAIL: the creation was not logged: %', row_to_json(e);
  end if;
  if pg_temp.as_('ec20', format('select public.app_founder_save_campaign(%L::jsonb)::text', pg_temp.campaign('{}'))) not like 'ERR:not_founder%' then
    raise exception 'FAIL: a member who is not the founder saved a campaign';
  end if;
  if pg_temp.save(pg_temp.campaign('{"delivery_limit": 0}')) not like 'ERR:invalid_request%' then
    raise exception 'FAIL: a delivery limit of 0 was accepted';
  end if;
  -- A draft is not served.
  if pg_temp.serve('ec11') is not null then raise exception 'FAIL: a draft was served'; end if;
  raise notice 'PASS: a new campaign is a draft with its delivery limit, its creation is logged with the founder as actor, a limit below 1 is refused, only the founder saves, and a draft is never served';
end $$;

-- 2. Allowed transitions only; founder only; publishing is logged with its reason.
do $$
declare v text;
begin
  if pg_temp.status('paused', 'x') not like 'ERR:invalid_transition%' then raise exception 'FAIL: a draft was paused'; end if;
  if pg_temp.status('draft', 'x') not like 'ERR:invalid_request%' then raise exception 'FAIL: a status was set back to draft'; end if;
  if pg_temp.as_('ec20', format('select public.app_founder_set_campaign_status(%L, %L, %L)::text', pg_temp.c(), 'active', 'x')) not like 'ERR:not_founder%'
     or pg_temp.as_('ec20', format('select public.app_founder_set_campaign_status(%L, %L)::text', pg_temp.c(), 'active')) not like 'ERR:not_founder%' then
    raise exception 'FAIL: a member who is not the founder changed a campaign''s status';
  end if;
  v := pg_temp.status('active', 'Pilot launch with Lc Dog Food');
  if v like 'ERR:%' then raise exception 'FAIL: publishing failed: %', v; end if;
  if pg_temp.status('active', 'again') not like 'ERR:invalid_transition%' then raise exception 'FAIL: a live campaign was published again'; end if;
  if not exists (select 1 from ads.campaign_status_events where campaign_id = pg_temp.c() and from_status = 'draft' and to_status = 'active'
                 and reason = 'Pilot launch with Lc Dog Food' and changed_by = 'founder:' || pg_temp.g('ec01')) then
    raise exception 'FAIL: publishing was not logged with its reason and actor';
  end if;
  raise notice 'PASS: draft to paused, back to draft and live to live are refused; only the founder changes status; publishing is logged with actor and reason';
end $$;

-- 3. A live campaign is locked for editing.
do $$
begin
  if pg_temp.save(pg_temp.campaign(jsonb_build_object('id', pg_temp.c(), 'headline', 'Changed mid-flight'))) not like 'ERR:campaign_live%' then
    raise exception 'FAIL: a live campaign was edited';
  end if;
  if (select headline from ads.campaigns where id = pg_temp.c()) <> 'Good food for good dogs' then
    raise exception 'FAIL: the live campaign changed';
  end if;
  raise notice 'PASS: editing a live campaign is refused (pause it first) and nothing changes';
end $$;

-- 4. The delivery limit stops serving: three members are served, the fourth is not.
do $$
declare v uuid; r record;
begin
  for i in 11..13 loop
    v := pg_temp.serve('ec' || i);
    if v is null then raise exception 'FAIL: member ec% was not served before the limit', i; end if;
    select * into r from ads.impressions where id = v;
    if r.campaign_id <> pg_temp.c() or r.surface <> 'feed' or r.match <> 'preference' then
      raise exception 'FAIL: the serve is wrong: %', row_to_json(r);
    end if;
  end loop;
  if pg_temp.serve('ec14') is not null or pg_temp.served() <> 3 then
    raise exception 'FAIL: the campaign was served past its delivery limit (% served)', pg_temp.served();
  end if;
  -- The serving trigger also refuses a serve past the limit (the race backstop).
  begin
    insert into ads.impressions (campaign_id, member_id, surface, match) values (pg_temp.c(), pg_temp.g('ec14'), 'feed', 'preference');
    raise exception 'FAIL: an impression past the limit was recorded';
  exception when others then
    if sqlerrm <> 'delivery_limit_reached' then raise; end if;
  end;
  if (pg_temp.as_('ec01', 'select public.app_founder_ads_lifecycle()::text')::jsonb -> 0 ->> 'served')::int <> 3
     or (pg_temp.as_('ec01', 'select public.app_founder_ads_lifecycle()::text')::jsonb -> 0 ->> 'delivery_limit')::int <> 3 then
    raise exception 'FAIL: the lifecycle read does not show 3 of 3 served';
  end if;
  raise notice 'PASS: three members are served, the fourth gets nothing once 3 of 3 are served, an insert past the limit is refused, and the founder sees 3 of 3';
end $$;

-- 5. Pause stops serving; resume needs room under the limit; a paused campaign can be edited.
do $$
declare v text;
begin
  if pg_temp.status('paused', 'Limit reached; review with the advertiser') like 'ERR:%' then raise exception 'FAIL: pausing failed'; end if;
  if pg_temp.status('active', 'resume') not like 'ERR:delivery_limit_reached%' then
    raise exception 'FAIL: a campaign at its limit was resumed';
  end if;
  v := pg_temp.save(pg_temp.campaign(jsonb_build_object('id', pg_temp.c(), 'delivery_limit', 5)));
  if v like 'ERR:%' then raise exception 'FAIL: a paused campaign could not be edited: %', v; end if;
  if pg_temp.serve('ec14') is not null then raise exception 'FAIL: a paused campaign was served'; end if;
  if pg_temp.status('active', 'Advertiser extended the limit to 5') like 'ERR:%' then raise exception 'FAIL: resuming failed'; end if;
  if pg_temp.serve('ec14') is null or pg_temp.served() <> 4 then raise exception 'FAIL: the resumed campaign was not served'; end if;
  raise notice 'PASS: a paused campaign is not served, can''t resume at its limit, can be edited (limit 3 to 5), and serves again once resumed';
end $$;

-- 6. End is final.
do $$
begin
  if pg_temp.status('completed', 'Pilot campaign finished') like 'ERR:%' then raise exception 'FAIL: ending failed'; end if;
  if pg_temp.serve('ec15') is not null then raise exception 'FAIL: an ended campaign was served'; end if;
  if pg_temp.status('active', 'reopen') not like 'ERR:campaign_ended%' or pg_temp.status('paused', 'x') not like 'ERR:campaign_ended%'
     or pg_temp.status('completed', 'x') not like 'ERR:campaign_ended%' then
    raise exception 'FAIL: an ended campaign changed status';
  end if;
  if pg_temp.save(pg_temp.campaign(jsonb_build_object('id', pg_temp.c()))) not like 'ERR:campaign_ended%' then
    raise exception 'FAIL: an ended campaign was edited';
  end if;
  if (select status from ads.campaigns where id = pg_temp.c()) <> 'completed' then raise exception 'FAIL: the ended campaign changed'; end if;
  raise notice 'PASS: an ended campaign is never served, can''t be resumed, paused, ended again or edited';
end $$;

-- 7. A draft can be ended; publishing refuses an end date that has passed.
do $$
declare d text; p text;
begin
  d := pg_temp.save(pg_temp.campaign(jsonb_build_object('name', 'Past dates', 'starts_on', current_date - 20, 'ends_on', current_date - 10)));
  p := pg_temp.as_('ec01', format('select public.app_founder_set_campaign_status(%L, %L, %L)::text', d, 'active', 'late'));
  if p not like 'ERR:campaign_dates_passed%' then raise exception 'FAIL: a campaign whose end date passed was published: %', p; end if;
  if pg_temp.as_('ec01', format('select public.app_founder_set_campaign_status(%L, %L)::text', d, 'completed')) like 'ERR:%' then
    raise exception 'FAIL: a draft could not be ended with the two-argument form';
  end if;
  if not exists (select 1 from ads.campaign_status_events where campaign_id = d::uuid and from_status = 'draft' and to_status = 'completed' and reason = 'No reason given') then
    raise exception 'FAIL: the two-argument form was not logged';
  end if;
  raise notice 'PASS: publishing refuses an end date that has passed; a draft can be ended, logged "No reason given" by the two-argument form';
end $$;

-- 8. The log: every change in order, with actor and reason; append-only; founder only.
do $$
declare
  got text;
  life jsonb := pg_temp.as_('ec01', 'select public.app_founder_ads_lifecycle()::text')::jsonb;
  mine jsonb;
begin
  select string_agg(coalesce(from_status, '-') || '>' || to_status, ' ' order by changed_at, id) into got
  from ads.campaign_status_events where campaign_id = pg_temp.c();
  if got <> '->draft draft>active active>paused paused>active active>completed' then
    raise exception 'FAIL: the log is %', got;
  end if;
  if exists (select 1 from ads.campaign_status_events where campaign_id = pg_temp.c() and changed_by <> 'founder:' || pg_temp.g('ec01')) then
    raise exception 'FAIL: an event has the wrong actor';
  end if;
  select x into mine from jsonb_array_elements(life) x where x->>'campaign_id' = pg_temp.c()::text;
  if jsonb_array_length(mine->'events') <> 5 or mine->'events'->4->>'reason' <> 'Pilot campaign finished' or mine->'events'->4->>'by' <> 'Founder'
     or (mine->>'served')::int <> 4 or (mine->>'delivery_limit')::int <> 5 then
    raise exception 'FAIL: the founder''s lifecycle read is wrong: %', mine;
  end if;
  begin
    update ads.campaign_status_events set reason = 'rewritten' where campaign_id = pg_temp.c();
    raise exception 'FAIL: a log entry was rewritten';
  exception when others then
    if sqlerrm not like 'campaign status events are kept%' then raise; end if;
  end;
  begin
    delete from ads.campaign_status_events where campaign_id = pg_temp.c();
    raise exception 'FAIL: a log entry was deleted';
  exception when others then
    if sqlerrm not like 'campaign status events are kept%' then raise; end if;
  end;
  if pg_temp.as_('ec20', 'select count(*)::text from ads.campaign_status_events') not like 'ERR:permission denied%'
     or pg_temp.as_('ec20', 'select public.app_founder_ads_lifecycle()::text') not like 'ERR:not_founder%' then
    raise exception 'FAIL: a member read the status log';
  end if;
  raise notice 'PASS: the log holds created, published, paused, resumed and ended in order with the founder and each reason; it can''t be rewritten or deleted; members can''t read it';
end $$;

-- Leave other tests' state as it was.
update ops.feature_switches set enabled = (select enabled from lc_switch) where feature = 'ads';
update ads.campaigns set status = 'active' where id in (select id from lc_paused);
update ops.member_launch_settings set founder_user_id = (select founder_user_id from lc_founder) where id;
