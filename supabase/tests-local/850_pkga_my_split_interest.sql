-- TEST ONLY (throwaway databases). SP-PRODUCT-003 v3.1 Package A (20270126900000).
--   1. app_earning_rules: members only; every value is the engine's own (the loyalty configuration and reading rules
--      in force, the video playback limit, the content-ad split); the referral points shown are exactly what a
--      referral award writes (behavioural: an award is made and its ledger row compared).
--   2. Membership interest: $5, $10, $15, $25 and custom whole-dollar amounts (1 to 500) are accepted, anything else is
--      refused; earlier $3 interest stays valid and current; no new interest toward a sample or official account
--      (withdrawing still works); the history stays append-only; the dialog funnel records only while
--      membership_interest is on; the founder's counts are founder only, genuine activity only, and labelled interest.
--   3. Repost muting: refused while repost_mutes is off; on, a muted member's reposts introduce nothing on Home while
--      their own posts stay; app_home_page keeps exactly the relationship rows of app_home_feed_page; unmuting
--      restores the post and works with the switch off; every change is in the history and the event stream;
--      members reach no table.
--   4. The three switches are created off and reported by app_features.
--
--   F 01 founder   M 02 member   R 03 followed member who reposts   P 04 creator M does not follow
--   X 05 sample creator   O 06 official account   N 07 another member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a85000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: pkga: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
create function pg_temp.ids(r jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e ->> 'id')::uuid order by o), '{}') from jsonb_array_elements(r) with ordinality x(e, o)
  where not coalesce((e ->> 'is_suggestion')::boolean, false);
$$;
create function pg_temp.feed(m text) returns jsonb language sql as $$
  select pg_temp.q(m, 'select coalesce(jsonb_agg(to_jsonb(x) order by x.ordinality), ''[]''::jsonb) from public.app_home_feed_page(''all'', null, null, 20) with ordinality x');
$$;
create function pg_temp.home(m text) returns jsonb language sql as $$
  select pg_temp.q(m, 'select coalesce(jsonb_agg(to_jsonb(x) order by x.ordinality), ''[]''::jsonb) from public.app_home_page(''all'', null, null, 20) with ordinality x');
$$;
create function pg_temp.intent(m text, c text, choice text) returns jsonb language sql as $$
  select pg_temp.q(m, format('select jsonb_build_object(''ok'', true) from public.app_record_support_intent(%L, %L) x', pg_temp.u(c), choice));
$$;
create function pg_temp.current_choice(m text, c text) returns text language sql as $$
  select pg_temp.q(m, format('select coalesce((select to_jsonb(i.choice) from public.app_support_intent(%L) i), ''null''::jsonb)', pg_temp.u(c))) #>> '{}';
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'pkga-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06', '07']) n;
reset role;
update public.profiles set username = 'pkga_' || right(id::text, 2), display_name = 'Package A ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a85000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('pkga-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'pkga-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'pkga-test') from unnest(array['02', '03', '04', '05', '07']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07']) n
on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'pkga test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'pkga test: none required');
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by)
values (pg_temp.u('05'), 'sample_creator', 'int.sports', 'Sample', 'pkga-test');
delete from social.official_account;
insert into social.official_account (user_id, set_up_by) values (pg_temp.u('06'), 'pkga-test');

-- Only this test's posts are live.
update social.posts set deleted_at = coalesce(hidden_at, now()) where deleted_at is null and author_id::text not like '00000000-0000-4000-8000-0000a85000%';
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('a1'), pg_temp.u('03'), 'R own post.', now() - interval '2 hours'),
  (pg_temp.u('b1'), pg_temp.u('04'), 'P post, reposted by R.', now() - interval '5 hours'),
  (pg_temp.u('b2'), pg_temp.u('04'), 'P post, reposted by R and N.', now() - interval '6 hours');
insert into social.follows (follower_id, creator_id, followed_at) values
  (pg_temp.u('02'), pg_temp.u('03'), now() - interval '30 days'),
  (pg_temp.u('02'), pg_temp.u('07'), now() - interval '30 days');
insert into social.reposts (reposter_id, post_id) values
  (pg_temp.u('03'), pg_temp.u('b1')), (pg_temp.u('03'), pg_temp.u('b2')), (pg_temp.u('07'), pg_temp.u('b2'));
insert into social.repost_firsts (reposter_id, post_id, first_at) values
  (pg_temp.u('03'), pg_temp.u('b1'), now() - interval '4 hours'),
  (pg_temp.u('03'), pg_temp.u('b2'), now() - interval '3 hours'),
  (pg_temp.u('07'), pg_temp.u('b2'), now() - interval '1 hour')
on conflict do nothing;

-- 4. Switches.
do $$
declare f jsonb := pg_temp.q('02', 'select public.app_features()');
begin
  perform pg_temp.ok(not (select bool_or(enabled) from ops.feature_switches where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes'))
                     and (select count(*) from ops.feature_switches where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes')) = 3,
                     'the three switches exist and are off');
  perform pg_temp.ok(f ->> 'my_split_tabs' = 'false' and f ->> 'membership_interest' = 'false' and f ->> 'repost_mutes' = 'false'
                     and f ->> 'community_champions' is not null, 'app_features reports the three switches, off, with the rest kept');
  raise notice 'PASS: pkga: the three switches are created off, independent, and reported by app_features';
end $$;

-- 1. The earning rules in force.
do $$
declare
  r jsonb := pg_temp.q('02', 'select public.app_earning_rules()');
  c record;
  rr record;
  v_before bigint;
  v_points integer;
begin
  select * into c from sim.loyalty_config_current();
  select * into rr from sim.reading_rules_current();
  perform pg_temp.ok(pg_temp.err(r) is null, 'a member reads the earning rules: ' || coalesce(pg_temp.err(r), ''));
  perform pg_temp.ok(pg_temp.err(pg_temp.q(null, 'select public.app_earning_rules()')) is not null, 'visitors cannot read the earning rules');
  perform pg_temp.ok((r #>> '{loyalty,version}') = c.version and (r #>> '{loyalty,base_points}')::int = c.base_points
                     and (r #>> '{loyalty,member_bonus_budget}')::int is not distinct from c.member_bonus_budget
                     and (r #>> '{loyalty,periodic_bonus_intro}')::int is not distinct from c.periodic_bonus_intro
                     and (r #>> '{loyalty,periodic_bonus_boosted}')::int is not distinct from c.periodic_bonus_boosted
                     and (r #>> '{loyalty,consistency_share}')::numeric = c.consistency_share
                     and (r #>> '{loyalty,consistency_min_latest_posts}')::int = c.consistency_min_latest_posts
                     and (r #>> '{loyalty,max_earning_creators}')::int is not distinct from c.max_earning_creators
                     and (r #>> '{loyalty,replacement_cooldown_hours}')::int is not distinct from c.replacement_cooldown_hours
                     and (r #>> '{loyalty,review_hold_days}')::int is not distinct from c.review_hold_days,
                     'the loyalty values are the configuration in force: ' || (r -> 'loyalty')::text);
  perform pg_temp.ok((r #>> '{reading,version}') = rr.version and (r #>> '{reading,text_floor_ms}')::int = rr.text_floor_ms
                     and (r #>> '{reading,photo_ms}')::int = rr.photo_ms
                     and (r #>> '{reading,video_required_share}')::numeric = rr.video_required_share
                     and (r #>> '{reading,video_max_rate}')::numeric = (sim.video_attention_policy() ->> 'max_rate')::numeric,
                     'the reading values are the rules in force');
  perform pg_temp.ok((r #>> '{content_ad_split,creator_pct}')::int = 40 and (r #>> '{content_ad_split,pool_pct}')::int = 20
                     and (r #>> '{content_ad_split,splitpost_pct}')::int = 40, 'the content-ad split is sim.split''s 40/20/40');
  perform pg_temp.ok(r::text !~* '(cents_per|per_point|value_per|cad|usd|dollar|shadow|pilot)', 'no value per point, currency or pilot figure');
  -- Behavioural: the referral points shown are what an award writes.
  v_points := (r #>> '{referral,points}')::int;
  update sim.reward_settings set paused = false;
  v_before := (select count(*) from sim.points_ledger where source_key = 'pkga-test-referral');
  perform sim.referral_award(pg_temp.u('07'), 'qualified_referral', 'pkga-test-referral', null);
  perform pg_temp.ok(v_before = 0 and (select points from sim.points_ledger where source_key = 'pkga-test-referral') = v_points
                     and v_points = sim.referral_points(),
                     format('the referral points shown (%s) are the points a referral award writes (%s)', v_points,
                            (select points from sim.points_ledger where source_key = 'pkga-test-referral')));
  raise notice 'PASS: pkga: app_earning_rules shows the configuration, reading rules, playback limit, split and referral points in force (the referral value proven by an award); members only; no money figure';
end $$;

-- 2. Membership interest.
do $$
declare
  r jsonb;
  n_events bigint;
begin
  foreach r in array array[pg_temp.intent('02', '03', 'usd_15'), pg_temp.intent('02', '04', 'usd_25'), pg_temp.intent('07', '03', 'usd_37'),
                           pg_temp.intent('07', '04', 'usd_500'), pg_temp.intent('03', '04', 'usd_5'), pg_temp.intent('03', '07', 'usd_10')] loop
    perform pg_temp.ok(pg_temp.err(r) is null, 'a whole-dollar amount is accepted: ' || coalesce(pg_temp.err(r), ''));
  end loop;
  perform pg_temp.ok(pg_temp.current_choice('02', '03') = 'usd_15' and pg_temp.current_choice('07', '03') = 'usd_37', 'the amount is current');
  foreach r in array array[pg_temp.intent('02', '07', 'usd_0'), pg_temp.intent('02', '07', 'usd_501'), pg_temp.intent('02', '07', 'usd_015'),
                           pg_temp.intent('02', '07', 'usd_15x'), pg_temp.intent('02', '07', 'usd_'), pg_temp.intent('02', '07', 'eur_5'),
                           pg_temp.intent('02', '07', 'usd_-5'), pg_temp.intent('02', '07', null)] loop
    perform pg_temp.ok(pg_temp.err(r) = 'invalid_request', 'anything but a whole-dollar amount from 1 to 500 is refused');
  end loop;
  -- An earlier $3 row (written before this migration) stays valid and current.
  insert into intent.support_intents (member_id, creator_id, choice, recorded_at) values (pg_temp.u('04'), pg_temp.u('03'), 'usd_3', now() - interval '2 days');
  perform pg_temp.ok(pg_temp.current_choice('04', '03') = 'usd_3', 'earlier $3 interest stays current');
  -- Never toward a sample or official account; withdrawing still works.
  perform pg_temp.ok(pg_temp.err(pg_temp.intent('02', '05', 'usd_10')) = 'not_available', 'no interest toward a sample creator');
  perform pg_temp.ok(pg_temp.err(pg_temp.intent('02', '06', 'usd_10')) = 'official_not_a_creator', 'no interest toward the official account (its own refusal, unchanged)');
  set local session_replication_role = replica;
  insert into intent.support_intents (member_id, creator_id, choice) values (pg_temp.u('02'), pg_temp.u('05'), 'usd_5');
  set local session_replication_role = origin;
  perform pg_temp.ok(pg_temp.err(pg_temp.intent('02', '05', 'withdrawn')) is null and pg_temp.current_choice('02', '05') is null,
                     'interest recorded toward a sample creator before can still be withdrawn');
  -- Append-only.
  begin
    update intent.support_intents set choice = 'usd_99' where member_id = pg_temp.u('02');
    raise exception 'FAIL: pkga: Support Intent history was edited';
  exception when others then
    perform pg_temp.ok(sqlerrm ~ 'append-only', 'Support Intent history stays append-only: ' || sqlerrm);
  end;
  -- The funnel: nothing while the switch is off.
  n_events := (select count(*) from analytics.events where name like 'support\_interest\_%');
  r := pg_temp.q('02', format('select to_jsonb(public.app_record_support_interest_step(%L, ''opened''))', pg_temp.u('03')));
  perform pg_temp.ok(r = 'false'::jsonb and (select count(*) from analytics.events where name like 'support\_interest\_%') = n_events,
                     'the funnel records nothing while membership_interest is off');
  perform pg_temp.switch('membership_interest', true);
  r := pg_temp.q('02', format('select to_jsonb(public.app_record_support_interest_step(%L, ''opened''))', pg_temp.u('03')));
  perform pg_temp.ok(r = 'true'::jsonb, 'the funnel records while membership_interest is on');
  perform pg_temp.q('02', format('select to_jsonb(public.app_record_support_interest_step(%L, ''amount_selected''))', pg_temp.u('03')));
  perform pg_temp.q('02', format('select to_jsonb(public.app_record_support_interest_step(%L, ''confirmed''))', pg_temp.u('03')));
  perform pg_temp.ok((select count(*) from analytics.events where name like 'support\_interest\_%' and actor_id = pg_temp.u('02')) = 3
                     and not exists (select 1 from analytics.events where name like 'support\_interest\_%' and props <> '{}'::jsonb),
                     'three steps recorded, with nothing about amounts');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select to_jsonb(public.app_record_support_interest_step(%L, ''paid''))', pg_temp.u('03')))) = 'invalid_request',
                     'an unknown step is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q(null, format('select to_jsonb(public.app_record_support_interest_step(%L, ''opened''))', pg_temp.u('03')))) is not null,
                     'visitors cannot record a step');
  -- The founder's counts. Genuine: 02->03 15, 02->04 25, 07->03 37, 07->04 500, 03->04 5, 03->07 10, 04->03 3 (7 amounts, 4 members,
  -- 3 creators, 595 dollars). 02->05 is withdrawn and a sample creator anyway.
  r := pg_temp.q('01', 'select public.app_founder_membership_interest()');
  perform pg_temp.ok(pg_temp.err(r) is null and (r ->> 'confirmed_interest')::int = 7 and (r ->> 'unique_members')::int = 4
                     and (r ->> 'unique_creators')::int = 3 and (r ->> 'hypothetical_monthly_dollars')::int = 595
                     and (r ->> 'custom_amounts')::int = 2 and r ->> 'label' ~ 'never a payment, pledge or revenue'
                     and (r #>> '{funnel_28d,opened,events}')::int = 1 and (r #>> '{funnel_28d,confirmed,members}')::int = 1,
                     'the founder''s counts: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_founder_membership_interest()')) is not null, 'founder only');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select ops.membership_interest_report()')) is not null
                     and pg_temp.err(pg_temp.q('02', format('select to_jsonb(ops.support_interest_record(%L, %L, ''opened''))', pg_temp.u('02'), pg_temp.u('03')))) is not null,
                     'members cannot call the server functions');
  raise notice 'PASS: pkga: membership interest: whole-dollar amounts 1 to 500 (and earlier $3), nothing else; never toward sample or official accounts (withdrawing works); append-only; the funnel only while on, with no amounts; the founder''s counts are genuine, founder only and labelled interest';
end $$;

-- 3. Repost muting.
do $$
declare
  before_ids uuid[];
  r jsonb;
begin
  before_ids := pg_temp.ids(pg_temp.feed('02'));
  perform pg_temp.ok(before_ids @> array[pg_temp.u('a1'), pg_temp.u('b1'), pg_temp.u('b2')], 'before: R''s post and both reposted posts are on Home');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select jsonb_build_object(''ok'', true) from public.app_mute_reposts(%L) x', pg_temp.u('03')))) = 'not_available',
                     'refused while repost_mutes is off');
  perform pg_temp.switch('repost_mutes', true);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select jsonb_build_object(''ok'', true) from public.app_mute_reposts(%L) x', pg_temp.u('02')))) = 'invalid_request',
                     'a member cannot mute their own reposts');
  r := pg_temp.q('02', format('select jsonb_build_object(''ok'', true) from public.app_mute_reposts(%L) x', pg_temp.u('03')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'M mutes R''s reposts: ' || coalesce(pg_temp.err(r), ''));
  perform pg_temp.q('02', format('select jsonb_build_object(''ok'', true) from public.app_mute_reposts(%L) x', pg_temp.u('03')));
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_reposts_muted(%L))', pg_temp.u('03'))) = 'true'::jsonb, 'app_reposts_muted says so');
  r := pg_temp.feed('02');
  perform pg_temp.ok(pg_temp.u('a1') = any (pg_temp.ids(r)), 'R''s own post stays on Home');
  perform pg_temp.ok(not (pg_temp.u('b1') = any (pg_temp.ids(r))), 'a post only R reposted leaves Home');
  perform pg_temp.ok(pg_temp.u('b2') = any (pg_temp.ids(r))
                     and (select (e ->> 'reposter_count')::int from jsonb_array_elements(r) e where (e ->> 'id')::uuid = pg_temp.u('b2')) = 1
                     and (select e #>> '{reposters,0,id}' from jsonb_array_elements(r) e where (e ->> 'id')::uuid = pg_temp.u('b2')) = pg_temp.u('07')::text,
                     'a post N also reposted stays, attributed to N alone');
  perform pg_temp.ok(pg_temp.ids(pg_temp.home('02')) = pg_temp.ids(r), 'app_home_page keeps exactly the relationship rows of app_home_feed_page');
  perform pg_temp.ok((select count(*) from social.repost_mute_events where member_id = pg_temp.u('02') and action = 'reposts_muted') = 1
                     and (select count(*) from analytics.events where name = 'reposts_muted' and actor_id = pg_temp.u('02')) = 1,
                     'one history row and one event, the repeat changing nothing');
  -- Unmuting works with the switch off, so a member can always undo it.
  perform pg_temp.switch('repost_mutes', false);
  r := pg_temp.q('02', format('select jsonb_build_object(''ok'', true) from public.app_unmute_reposts(%L) x', pg_temp.u('03')));
  perform pg_temp.ok(pg_temp.err(r) is null and pg_temp.ids(pg_temp.feed('02')) = before_ids, 'unmuting restores Home exactly');
  perform pg_temp.ok((select count(*) from social.repost_mute_events where member_id = pg_temp.u('02') and action = 'reposts_unmuted') = 1
                     and (select count(*) from analytics.events where name = 'reposts_unmuted' and actor_id = pg_temp.u('02')) = 1, 'the unmute is recorded');
  begin
    delete from social.repost_mute_events where member_id = pg_temp.u('02');
    raise exception 'FAIL: pkga: repost mute history was deleted';
  exception when others then
    perform pg_temp.ok(sqlerrm ~ 'append-only', 'repost mute history stays append-only: ' || sqlerrm);
  end;
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(count(*)) from social.repost_mutes')) is not null
                     and pg_temp.err(pg_temp.q('02', 'select to_jsonb(count(*)) from social.repost_mute_events')) is not null
                     and pg_temp.err(pg_temp.q('02', format('select jsonb_build_object(''ok'', true) from ops.repost_mute_record(%L, %L, ''reposts_muted'') x', pg_temp.u('02'), pg_temp.u('03')))) is not null,
                     'members reach no table or server function');
  perform pg_temp.ok(pg_temp.err(pg_temp.q(null, format('select to_jsonb(public.app_reposts_muted(%L))', pg_temp.u('03')))) is not null, 'visitors cannot ask');
  raise notice 'PASS: pkga: repost muting: off refuses; on, the muted member''s reposts leave Home while their own posts stay; app_home_page keeps the feed''s rows; unmuting restores Home, also with the switch off; history and events recorded; tables closed';
end $$;

rollback;
