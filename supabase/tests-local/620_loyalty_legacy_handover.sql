-- TEST ONLY (throwaway databases). The legacy handover (20270116000000): once
-- clique_loyalty is enabled, legacy gam2-v1 content and engagement issuance
-- stops for good (until the owner restores it explicitly). One transaction,
-- rolled back at the end, so nothing here stays (the switch, the handover and
-- every member included).
--
-- Proves, state by state (never switched, on, off after on, global pause,
-- loyalty emergency, restored, on again):
--   * never switched: legacy behaves as before (a save and a meaningful
--     comment earn, a daily limit is recorded, app_latest_award reports it);
--   * on: a like, save, meaningful comment, repost, share, video completion
--     or original post on any creator writes nothing to sim.points_ledger or
--     sim.unrewarded (no limit, duplicate or repetitive rows), app_latest_award
--     and app_video_session_report report no legacy award or limit; a Clique
--     creator's qualified read earns loyalty base once per canonical post
--     (a second qualification and interactions earn no second base); a quiet
--     member with no like or comment qualifies; the bonus is a separate
--     ledger component; a non-Clique creator's post earns nothing; the legacy
--     part of app_points_balance is unchanged; no member has both a legacy
--     and a loyalty award for a post created after the switch;
--   * the handover is recorded once (sim.legacy_handover, sim.economy_events),
--     by any path, and nobody can change the record directly;
--   * off after on, the global pause and the loyalty emergency never undo it:
--     legacy content issuance stays stopped, no unrewarded rows;
--   * qualified referral awards work in every state;
--   * ops.restore_legacy_content_awards refuses members, a wrong phrase, no
--     actor or reason, and the switch on; with the phrase it restores legacy
--     issuance and is recorded; enabling the switch again retires it again;
--   * nothing already recorded changes.
--
--   Members 00000c62 0001 founder, 0002 engaged member M, 0003 quiet member Q, 0004 referrer R;
--   creators 0101 C (in M's and Q's Clique), 0102 N (not in a Clique), 0103 B (bonus weeks)
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000c62' || n)::uuid $$;
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated;
create function pg_temp.err(q text) returns text language plpgsql as $$
begin
  execute q;
  return null;
exception when others then
  return sqlerrm;
end $$;
create temp table c62_t0 as
select sim.loyalty_period_start(c.period_anchor, c.consistency_period_days, now()) - interval '6 weeks' as t0
from sim.loyalty_configs c where c.version = 'loyalty-v0';
create function pg_temp.at(w numeric) returns timestamptz language sql stable as $$ select t0 + make_interval(secs => w * 7 * 86400) from c62_t0 $$;
create function pg_temp.set_switch(on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_, updated_at = now(), updated_by = 'handover-test' where feature = 'clique_loyalty' $$;
create function pg_temp.post(creator text, w numeric default null) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at)
  values (pg_temp.u(creator), 'Handover post ' || gen_random_uuid()::text, coalesce(pg_temp.at(w), now())) returning id $$;
-- A server-confirmed qualified view at week w (the engine's trigger awards it while the switch is on).
create function pg_temp.view(m text, post uuid, w numeric) returns void language sql as $$
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
  select pg_temp.u(m), s.id, s.author_id, 'text', 'reading', gen_random_uuid(), 'reading-v0', 3000, 3000, pg_temp.at(w)
  from social.posts s where s.id = post $$;
-- Every engagement on a post by member m: like, save, meaningful comment (twice, same text), repost, share,
-- a video completion (through sim.award as app_video_session_report calls it).
create function pg_temp.engage(m text, p uuid) returns void language plpgsql as $$
begin
  insert into social.likes (user_id, post_id) values (pg_temp.u(m), p);
  insert into social.saves (member_id, post_id) values (pg_temp.u(m), p);
  insert into social.comments (post_id, author_id, body) values (p, pg_temp.u(m), 'A thoughtful comment about this post, ' || p::text);
  insert into social.comments (post_id, author_id, body) values (p, pg_temp.u(m), 'A thoughtful comment about this post, ' || p::text);
  insert into social.reposts (reposter_id, post_id) values (pg_temp.u(m), p);
  insert into social.shares (member_id, post_id, channel) values (pg_temp.u(m), p, 'copy_link');
  -- A verified share, as sim.share_verification awards it.
  perform sim.award(pg_temp.u(m), 'external_share', 'share-verified:' || pg_temp.u(m) || ':' || p, (select author_id from social.posts where id = p), p);
  perform sim.award(pg_temp.u(m), 'video_completion', 'video:' || pg_temp.u(m) || ':' || p, (select author_id from social.posts where id = p), p);
end $$;
create function pg_temp.legacy_rows(m text) returns bigint language sql as $$
  select (select count(*) from sim.points_ledger where member_id = pg_temp.u(m)) + (select count(*) from sim.unrewarded where member_id = pg_temp.u(m)) $$;
create function pg_temp.legacy_confirmed(m text) returns bigint language sql as $$
  select (x -> 'sources' -> 0 ->> 'confirmed')::bigint from (select sim.loyalty_points_balance(pg_temp.u(m)) x) b $$;
create function pg_temp.referral(n integer) returns boolean language plpgsql as $$
begin
  perform sim.award(pg_temp.u('0004'), 'qualified_referral', 'referral:c62-' || n, pg_temp.u('0102'), null);
  return exists (select 1 from sim.points_ledger where source_key = 'referral:c62-' || n and action = 'qualified_referral' and points > 0);
end $$;
create function pg_temp.retired() returns boolean language sql as $$ select retired_at is not null from sim.legacy_handover where id $$;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'ho-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002', '0003', '0004', '0101', '0102', '0103']) n;
reset role;
update public.profiles p set username = 'ho_' || n, display_name = 'Ho ' || n
from unnest(array['0001', '0002', '0003', '0004', '0101', '0102', '0103']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'ho-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ho-test') from unnest(array['0002', '0003', '0004', '0101', '0102', '0103']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0001', '0002', '0003', '0004', '0101', '0102', '0103']) n
on conflict do nothing;
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u(f), pg_temp.u(c), pg_temp.at(-0.2) from (values ('0002', '0101'), ('0003', '0101'), ('0002', '0102'), ('0002', '0103')) v(f, c);
insert into social.clique_members (fan_id, creator_id, added_at)
select pg_temp.u(f), pg_temp.u(c), pg_temp.at(-0.1) from (values ('0002', '0101'), ('0003', '0101'), ('0002', '0103')) v(f, c);
do $$
begin
  if to_regprocedure('ops.set_loyalty_delegate(text, text, text, integer, text)') is not null then
    perform ops.set_loyalty_delegate('founder', 'handover-test', 'all', 1, 'Test delegate (rolled back)');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Never switched: legacy behaves as before.
do $$
declare p uuid; q uuid; i integer; r jsonb;
begin
  if pg_temp.retired() or exists (select 1 from sim.economy_events where setting = 'legacy_content_retired')
     or (pg_temp.call('0002', 'select public.app_features()') ->> 'legacy_content_retired')::boolean is distinct from false then
    raise exception 'FAIL: legacy handover: the migration recorded a handover with the switch off';
  end if;
  p := pg_temp.post('0102');
  insert into social.saves (member_id, post_id) values (pg_temp.u('0002'), p);
  insert into social.comments (post_id, author_id, body) values (p, pg_temp.u('0002'), 'A thoughtful comment before the handover, about this post');
  if (select count(*) from sim.points_ledger where member_id = pg_temp.u('0002') and post_id = p and action in ('save', 'meaningful_comment') and points > 0) <> 2 then
    raise exception 'FAIL: legacy handover: switch never on, a save and a meaningful comment did not earn as before';
  end if;
  -- gam2-v1 counts 5 saves a day: the sixth is recorded as a daily limit and reported as such.
  for i in 1..5 loop
    q := pg_temp.post('0102');
    insert into social.saves (member_id, post_id) values (pg_temp.u('0002'), q);
  end loop;
  if not exists (select 1 from sim.unrewarded where member_id = pg_temp.u('0002') and post_id = q and reason = 'daily_limit') then
    raise exception 'FAIL: legacy handover: switch never on, the daily limit was not recorded as before';
  end if;
  r := pg_temp.call('0002', format('select public.app_latest_award(%L, %L)', q, 'save'));
  if r ->> 'status' <> 'limit_reached' then
    raise exception 'FAIL: legacy handover: switch never on, app_latest_award did not report the limit: %', r;
  end if;
  if not pg_temp.referral(1) then
    raise exception 'FAIL: legacy handover: switch never on, a qualified referral was not awarded';
  end if;
  raise notice 'PASS: legacy handover: never switched, legacy gam2-v1 behaves as before (a save and a comment earn, the sixth save is a daily limit, reported; a qualified referral is awarded)';
end $$;

create temp table c62_before as
select (select jsonb_agg(to_jsonb(l) order by l.id) from sim.points_ledger l) as ledger,
       (select jsonb_agg(to_jsonb(u) order by u.source_key) from sim.unrewarded u) as unrewarded,
       pg_temp.legacy_confirmed('0002') as m_confirmed,
       (select max(id) from sim.economy_events) as last_event;

-- ---------------------------------------------------------------------------
-- On: the handover is recorded once, by the switch itself.
select pg_temp.set_switch(true);
do $$
declare e record;
begin
  if not pg_temp.retired() or (select retired_by from sim.legacy_handover) <> 'handover-test'
     or (select retired_reason from sim.legacy_handover) !~ 'clique_loyalty was enabled' then
    raise exception 'FAIL: legacy handover: enabling clique_loyalty did not record the handover';
  end if;
  select * into e from sim.economy_events where setting = 'legacy_content_retired';
  if (select count(*) from sim.economy_events where setting = 'legacy_content_retired') <> 1 or not e.value or e.actor <> 'system.handover' then
    raise exception 'FAIL: legacy handover: the handover was not recorded once in sim.economy_events';
  end if;
  -- Enabling it again (or touching the row) records nothing more.
  update ops.feature_switches set enabled = true, updated_by = 'handover-test-2' where feature = 'clique_loyalty';
  if (select count(*) from sim.economy_events where setting = 'legacy_content_retired') <> 1 or (select retired_by from sim.legacy_handover) <> 'handover-test' then
    raise exception 'FAIL: legacy handover: a second enable recorded a second handover';
  end if;
  if pg_temp.err('update sim.legacy_handover set retired_at = null where id') !~ 'legacy_handover_changed_outside_its_functions'
     or pg_temp.err('delete from sim.legacy_handover') !~ 'legacy_handover_changed_outside_its_functions'
     or pg_temp.err($q$select sim.retire_legacy_content('x', 'y')$q$) is not null then
    raise exception 'FAIL: legacy handover: the record can be changed directly';
  end if;
  if (pg_temp.call('0002', 'select public.app_features()') ->> 'legacy_content_retired')::boolean is not true then
    raise exception 'FAIL: legacy handover: app_features does not say legacy content awards are retired';
  end if;
  if pg_temp.call('0002', $q$select to_jsonb(true) from (select sim.retire_legacy_content('a', 'bbb')) x$q$) ->> 'error' !~ 'permission denied'
     or pg_temp.call('0001', $q$select to_jsonb(true) from (select ops.restore_legacy_content_awards('founder', 'reason', 'RESTORE LEGACY CONTENT AWARDS')) x$q$) ->> 'error' !~ 'permission denied'
     or pg_temp.call('0002', $q$select to_jsonb(sim.legacy_content_stopped('like'))$q$) ->> 'error' !~ 'permission denied' then
    raise exception 'FAIL: legacy handover: a member or the founder in the app can reach the handover functions';
  end if;
  raise notice 'PASS: legacy handover: enabling clique_loyalty records the handover once (who, why, when, in sim.economy_events); the record cannot be changed directly; app_features names it; members and the founder in the app cannot reach the handover functions';
end $$;

-- On: no legacy issuance or refusal for any content action on any creator; loyalty base once per canonical post.
do $$
declare pn uuid; pc uuid; dup uuid; m_rows bigint; q_rows bigint; r jsonb; v uuid; first_base integer; i integer;
begin
  m_rows := pg_temp.legacy_rows('0002');
  q_rows := pg_temp.legacy_rows('0003');
  pn := pg_temp.post('0102');
  pc := pg_temp.post('0101', 5.5);
  perform pg_temp.engage('0002', pn);
  perform pg_temp.engage('0002', pc);
  -- More saves than the old daily count: no limit rows.
  for i in 1..6 loop
    insert into social.saves (member_id, post_id) values (pg_temp.u('0002'), pg_temp.post('0102'));
  end loop;
  -- Publishing earns nothing and records nothing (a repeated text included).
  insert into social.posts (author_id, body) values (pg_temp.u('0002'), 'Same words twice'), (pg_temp.u('0002'), 'Same words twice');
  if pg_temp.legacy_rows('0002') <> m_rows then
    raise exception 'FAIL: legacy handover: on, an engagement or post wrote sim.points_ledger or sim.unrewarded: %',
      (select jsonb_agg(jsonb_build_object('action', action, 'reason', reason)) from sim.unrewarded where member_id = pg_temp.u('0002') and created_at >= (select retired_at from sim.legacy_handover));
  end if;
  -- The member reads say no legacy award or limit, even for the earlier one.
  r := pg_temp.call('0002', format('select public.app_latest_award(%L, %L)', (select post_id from sim.unrewarded where member_id = pg_temp.u('0002') and reason = 'daily_limit' limit 1), 'save'));
  if r ->> 'status' <> 'none' or pg_temp.call('0002', format('select public.app_latest_award(%L, %L)', pn, 'meaningful_comment')) ->> 'status' <> 'none' then
    raise exception 'FAIL: legacy handover: on, app_latest_award reports a legacy award or limit: %', r;
  end if;
  insert into sim.video_sessions (member_id, post_id, duration_ms, started_at, outcome, finished_at)
  values (pg_temp.u('0002'), pn, 10000, now() - interval '1 hour', 'limit_reached', now()) returning id into v;
  if pg_temp.call('0002', format('select public.app_video_session_report(%L, %L::jsonb, true)', v, '[]')) ->> 'status' <> 'not_qualified' then
    raise exception 'FAIL: legacy handover: on, an earlier limit_reached video session is reported again';
  end if;
  insert into sim.video_sessions (member_id, post_id, duration_ms, started_at)
  values (pg_temp.u('0002'), pg_temp.post('0102'), 10000, now() - interval '1 hour') returning id into v;
  r := pg_temp.call('0002', format('select public.app_video_session_report(%L, %L::jsonb, true)', v, '[[0, 10000]]'));
  if r ->> 'status' <> 'not_qualified' or (r ->> 'points')::int <> 0 or pg_temp.legacy_rows('0002') <> m_rows then
    raise exception 'FAIL: legacy handover: on, a completed video earned or reported a legacy award: %', r;
  end if;

  -- The Clique creator's post: one qualified read earns base, once per canonical post.
  perform pg_temp.view('0002', pc, 5.51);
  first_base := (select coalesce(sum(points), 0) from sim.loyalty_ledger where member_id = pg_temp.u('0002') and post_id = pc and component = 'base');
  if first_base <= 0 then
    raise exception 'FAIL: legacy handover: on, a Clique creator''s qualified read did not earn loyalty base';
  end if;
  -- A second qualification of the same canonical post: the creator posts the same text again.
  insert into social.posts (author_id, body, created_at)
  select author_id, body, pg_temp.at(5.515) from social.posts where id = pc returning id into dup;
  perform pg_temp.view('0002', dup, 5.52);
  perform pg_temp.call('0002', format('select public.app_loyalty_award(%L)', pc));
  insert into social.comments (post_id, author_id, body) values (pc, pg_temp.u('0002'), 'Another thoughtful comment on the same post, later on');
  if (select count(*) from sim.loyalty_awards where member_id = pg_temp.u('0002') and canonical_post_id = pc) <> 1
     or (select coalesce(sum(points), 0) from sim.loyalty_ledger where member_id = pg_temp.u('0002') and post_id in (pc, dup) and component = 'base') <> first_base then
    raise exception 'FAIL: legacy handover: on, a second qualification or interaction gave a second base';
  end if;
  -- The quiet member: no like, save or comment at all, and still qualifies.
  perform pg_temp.view('0003', pc, 5.53);
  if exists (select 1 from social.likes where user_id = pg_temp.u('0003')) or exists (select 1 from social.comments where author_id = pg_temp.u('0003'))
     or (select coalesce(sum(points), 0) from sim.loyalty_ledger where member_id = pg_temp.u('0003') and post_id = pc and component = 'base') <= 0
     or pg_temp.legacy_rows('0003') <> q_rows then
    raise exception 'FAIL: legacy handover: on, a quiet member did not qualify, or legacy rows were written';
  end if;
  -- A creator outside the Clique: read and engaged with, nothing from either engine.
  perform pg_temp.view('0002', pn, 5.54);
  if exists (select 1 from sim.loyalty_ledger where post_id = pn) or exists (select 1 from sim.points_ledger where post_id = pn)
     or exists (select 1 from sim.unrewarded where post_id = pn) then
    raise exception 'FAIL: legacy handover: on, a post by a creator outside the Clique earned';
  end if;
  raise notice 'PASS: legacy handover: on, a like, save, meaningful comment, repost, share, video completion or original post on any creator writes nothing to sim.points_ledger or sim.unrewarded (no daily limit, duplicate or repetitive rows); app_latest_award and app_video_session_report report no legacy award or limit';
  raise notice 'PASS: legacy handover: on, a Clique creator''s qualified read earns base (%) once per canonical post (a second qualification and interactions add none); a quiet member qualifies; a creator outside the Clique earns nothing', first_base;
end $$;

-- On: the bonus is a separate component; consistent weeks of a Clique creator earn base and bonus apart.
do $$
declare p uuid;
begin
  for wk in 0..2 loop
    for i in 1..3 loop
      p := pg_temp.post('0103', wk + i * 0.2);
      perform pg_temp.view('0002', p, wk + i * 0.2 + 0.01);
    end loop;
  end loop;
  if (select count(*) from sim.loyalty_ledger where member_id = pg_temp.u('0002') and creator_id = pg_temp.u('0103') and component = 'base') <> 9
     or (select count(*) from sim.loyalty_ledger where member_id = pg_temp.u('0002') and creator_id = pg_temp.u('0103') and component = 'bonus') < 1
     or exists (select 1 from sim.loyalty_awards a where a.member_id = pg_temp.u('0002') and a.creator_id = pg_temp.u('0103')
                and a.base_points <> coalesce((select sum(l.points) from sim.loyalty_ledger l where l.award_id = a.id and l.component = 'base'), 0)) then
    raise exception 'FAIL: legacy handover: on, base and bonus are not separate ledger components';
  end if;
  raise notice 'PASS: legacy handover: on, nine consistent reads earn nine base entries, and the consistency bonus is its own ledger component';
end $$;

-- On: the one balance keeps the legacy part as it was; no post has awards from both engines; referrals still work.
do $$
declare b jsonb;
begin
  b := pg_temp.call('0002', 'select public.app_points_balance()');
  if (b -> 'sources' -> 0 ->> 'source') <> 'gam2-v1' or (b -> 'sources' -> 0 ->> 'confirmed')::bigint <> (select m_confirmed from c62_before)
     or (b ->> 'balance')::bigint <> (b -> 'sources' -> 0 ->> 'confirmed')::bigint + (b -> 'sources' -> 1 ->> 'confirmed')::bigint then
    raise exception 'FAIL: legacy handover: on, the legacy part of app_points_balance changed: %', b;
  end if;
  if exists (select 1 from sim.points_ledger l join sim.loyalty_awards a on a.member_id = l.member_id and a.post_id = l.post_id
             join social.posts s on s.id = l.post_id
             where s.created_at >= (select retired_at from sim.legacy_handover) or l.created_at >= (select retired_at from sim.legacy_handover)) then
    raise exception 'FAIL: legacy handover: a member has both a legacy and a loyalty award for a post after the switch';
  end if;
  if not pg_temp.referral(2) then
    raise exception 'FAIL: legacy handover: on, a qualified referral was not awarded';
  end if;
  raise notice 'PASS: legacy handover: on, app_points_balance keeps the legacy part (% confirmed) and adds loyalty; no member has a legacy and a loyalty award for the same post after the switch; a qualified referral is awarded', (b -> 'sources' -> 0 ->> 'confirmed');
end $$;

-- ---------------------------------------------------------------------------
-- Off after on: content earning is paused, legacy stays retired.
select pg_temp.set_switch(false);
do $$
declare p uuid; m_rows bigint; i integer;
begin
  m_rows := pg_temp.legacy_rows('0002');
  if not pg_temp.retired() or (pg_temp.call('0002', 'select public.app_features()') ->> 'legacy_content_retired')::boolean is not true then
    raise exception 'FAIL: legacy handover: turning clique_loyalty off undid the handover';
  end if;
  p := pg_temp.post('0101', 5.6);
  perform pg_temp.engage('0002', p);
  for i in 1..6 loop
    insert into social.saves (member_id, post_id) values (pg_temp.u('0002'), pg_temp.post('0102'));
  end loop;
  if pg_temp.legacy_rows('0002') <> m_rows then
    raise exception 'FAIL: legacy handover: off after on, legacy content issuance or a refusal came back';
  end if;
  perform pg_temp.view('0002', p, 5.61);
  if pg_temp.call('0002', format('select public.app_loyalty_award(%L)', p)) ->> 'error' <> 'not_available'
     or exists (select 1 from sim.loyalty_awards where post_id = p) then
    raise exception 'FAIL: legacy handover: off after on, the loyalty engine did not refuse with its own reason';
  end if;
  if pg_temp.legacy_confirmed('0002') <> (select m_confirmed from c62_before) then
    raise exception 'FAIL: legacy handover: off after on, the legacy balance changed';
  end if;
  if not pg_temp.referral(3) then
    raise exception 'FAIL: legacy handover: off after on, a qualified referral was not awarded';
  end if;
  raise notice 'PASS: legacy handover: off after on, content earning is paused (the loyalty engine refuses: not_available), legacy stays retired (no award, no daily limit or duplicate row), the legacy balance is unchanged, a qualified referral is awarded';
end $$;

-- The global pause and the loyalty emergency keep their meaning and never undo the handover.
do $$
declare m_rows bigint;
begin
  m_rows := pg_temp.legacy_rows('0002');
  update sim.reward_settings set paused = true where id;
  if pg_temp.referral(4) then
    raise exception 'FAIL: legacy handover: the global pause no longer pauses referral awards';
  end if;
  update sim.reward_settings set paused = false where id;
  if not pg_temp.retired() then
    raise exception 'FAIL: legacy handover: the global pause undid the handover';
  end if;
  perform ops.set_loyalty_emergency('handover-test', 'Handover test: earning paused', true, false, null, null);
  perform ops.set_loyalty_emergency('handover-test', 'Handover test: controls off', false, false, null, null);
  insert into social.saves (member_id, post_id) values (pg_temp.u('0002'), pg_temp.post('0102'));
  if not pg_temp.retired() or pg_temp.legacy_rows('0002') <> m_rows or not pg_temp.referral(5) then
    raise exception 'FAIL: legacy handover: the loyalty emergency undid the handover, or a referral was refused after it';
  end if;
  raise notice 'PASS: legacy handover: the global pause still pauses everything (a referral too) and the loyalty emergency still pauses loyalty earning; neither undoes the handover; referrals are awarded again afterwards';
end $$;

-- ---------------------------------------------------------------------------
-- Restoring: owner only, explicit, refused while the switch is on, recorded.
do $$
declare p uuid; events bigint;
begin
  events := (select count(*) from sim.economy_events where setting = 'legacy_content_retired');
  if pg_temp.err($q$select ops.restore_legacy_content_awards('owner', 'Back to legacy', 'restore')$q$) !~ 'confirmation_required'
     or pg_temp.err($q$select ops.restore_legacy_content_awards('owner', 'Back to legacy', null)$q$) !~ 'confirmation_required'
     or pg_temp.err($q$select ops.restore_legacy_content_awards('Owner Name', 'Back to legacy', 'RESTORE LEGACY CONTENT AWARDS')$q$) !~ 'actor_required'
     or pg_temp.err($q$select ops.restore_legacy_content_awards('owner', 'no', 'RESTORE LEGACY CONTENT AWARDS')$q$) !~ 'reason_required' then
    raise exception 'FAIL: legacy handover: the restore accepts a wrong phrase, no actor or no reason';
  end if;
  perform pg_temp.set_switch(true);
  if pg_temp.err($q$select ops.restore_legacy_content_awards('owner', 'Back to legacy', 'RESTORE LEGACY CONTENT AWARDS')$q$) !~ 'clique_loyalty_on' then
    raise exception 'FAIL: legacy handover: the restore is accepted while clique_loyalty is on';
  end if;
  perform pg_temp.set_switch(false);
  if not pg_temp.retired() or (select count(*) from sim.economy_events where setting = 'legacy_content_retired') <> events then
    raise exception 'FAIL: legacy handover: a refused restore changed something';
  end if;
  perform ops.restore_legacy_content_awards('owner', 'Handover test: back to legacy', 'RESTORE LEGACY CONTENT AWARDS');
  if pg_temp.retired() or not exists (select 1 from sim.economy_events where setting = 'legacy_content_retired' and not value and actor = 'owner'
                                                                       and reason = 'Handover test: back to legacy') then
    raise exception 'FAIL: legacy handover: the restore did not undo the handover with its record';
  end if;
  if pg_temp.err($q$select ops.restore_legacy_content_awards('owner', 'Back to legacy', 'RESTORE LEGACY CONTENT AWARDS')$q$) !~ 'not_retired' then
    raise exception 'FAIL: legacy handover: a second restore was accepted';
  end if;
  p := pg_temp.post('0102');
  insert into social.comments (post_id, author_id, body) values (p, pg_temp.u('0002'), 'A thoughtful comment after the restore, about this post');
  if not exists (select 1 from sim.points_ledger where member_id = pg_temp.u('0002') and post_id = p and action = 'meaningful_comment') then
    raise exception 'FAIL: legacy handover: after the restore, legacy content awards did not issue again';
  end if;
  -- Enabling the switch again records a new handover.
  perform pg_temp.set_switch(true);
  if not pg_temp.retired() or (select count(*) from sim.economy_events where setting = 'legacy_content_retired' and value) <> 2 then
    raise exception 'FAIL: legacy handover: enabling clique_loyalty after a restore did not record a new handover';
  end if;
  raise notice 'PASS: legacy handover: the restore refuses a wrong or missing phrase, no actor or reason, and the switch on; with the phrase it undoes the handover (recorded with actor and reason) and legacy content awards issue again; enabling the switch again records a new handover';
end $$;

-- Nothing recorded before the handover changed.
do $$
begin
  if exists (select 1 from jsonb_array_elements((select ledger from c62_before)) x
             where not exists (select 1 from sim.points_ledger l where to_jsonb(l) = x))
     or exists (select 1 from jsonb_array_elements((select unrewarded from c62_before)) x
                where not exists (select 1 from sim.unrewarded u where to_jsonb(u) = x))
     or exists (select 1 from sim.economy_events where id <= (select last_event from c62_before) and setting = 'legacy_content_retired') then
    raise exception 'FAIL: legacy handover: a legacy ledger, unrewarded or audit row recorded before the handover changed';
  end if;
  raise notice 'PASS: legacy handover: every legacy ledger, unrewarded and audit row recorded before the handover is exactly as it was';
end $$;

rollback;
\o
