-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 round 3 stream L
-- (20270113000000): loyalty structure and integrity governance on the C2
-- engine (20270110000000). One transaction, rolled back at the end.
--
-- Qualified readings are written straight into sim.reading_qualifications
-- with a server time in the past (as 560 does); opens and brief views are
-- sessions that never qualified, plus likes; the end to end cases go through
-- real reading sessions, blocks and reports at the current time.
--
-- Proves:
--   A. the weekly consistency bonus rests on consistency established BEFORE
--      the reading that triggers it, by qualified readings of eligible new
--      Clique posts: an open or brief view earns nothing and advances
--      nothing; a qualified reading of an old post or of a post from before
--      the creator joined the Clique earns nothing and credits nothing; the
--      first ever week earns no bonus; one late reading never pays the bonus
--      for the credit it creates; a held, declined or confirmed-fraud reading
--      establishes nothing; a week after time away within grace keeps the
--      boost, beyond grace it decays to Connected (never a reset of base);
--   B. the 14 day replacement cooldown (configuration, not approved) and each
--      safety exception (the member's block, the creator's block, the
--      member's report, the creator's suspension), a mute keeping its slot,
--      and that the exceptions cannot cycle slots: a report outside the
--      window, adding the creator back, and more than the allowed number of
--      member-initiated safety removals all cool like an ordinary removal;
--      a real block end to end;
--   C. loyalty-eb2 is the staging candidate, loyalty-v0 the fallback in
--      force; the candidate goes in force only with the typed phrase, by the
--      founder or a delegate, recorded; never by ops.set_loyalty_config alone
--      or a direct update;
--   D. emergency controls are founder or delegate only, audited, with a
--      review date at most 14 days ahead (illustrative), lapse on it, and the
--      member sees the actual status; delegations expire, can be revoked and
--      cannot be passed on;
--   E. review holds resolve on their due date (released without a finding,
--      declined with a confirmed one), once, on the member's next award or
--      the scheduled step;
--   F. no configuration can make reciprocity, pair concentration or volume
--      hold on its own; reciprocity plus volume together is still legitimate.
--
--   Members 00000c58 0001 founder, 0002..0030; creators 0101..0170.
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000c58' || n)::uuid $$;
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if n = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated, anon;

create temp table c58_t0 as
select sim.loyalty_period_start(c.period_anchor, c.consistency_period_days, now()) - interval '30 weeks' as t0
from sim.loyalty_configs c where c.version = 'loyalty-eb2';
create function pg_temp.at(w numeric) returns timestamptz language sql stable as $$ select t0 + make_interval(secs => w * 7 * 86400) from c58_t0 $$;
create function pg_temp.join_clique(fan text, creator text, w numeric) returns void language sql as $$
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u(fan), pg_temp.u(creator), pg_temp.at(w) - interval '1 hour')
  on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u(fan), pg_temp.u(creator), pg_temp.at(w)) $$;
create function pg_temp.remove(fan text, creator text, w numeric, why text default 'removed') returns void language sql as $$
  update social.clique_members set removed_at = pg_temp.at(w), removal_reason = why
  where fan_id = pg_temp.u(fan) and creator_id = pg_temp.u(creator) and removed_at is null $$;
create function pg_temp.post(creator text, w numeric) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at) values (pg_temp.u(creator), 'Post ' || gen_random_uuid()::text, pg_temp.at(w)) returning id $$;
create function pg_temp.award(m text, post uuid) returns jsonb language sql as $$
  select pg_temp.call(m, format('select public.app_loyalty_award(%L)', post)) $$;
-- A server-confirmed qualified reading at week w (the engine's trigger awards it), then the member's answer.
create function pg_temp.view(m text, post uuid, w numeric) returns jsonb language plpgsql as $$
begin
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
  select pg_temp.u(m), s.id, s.author_id, 'text', 'reading', gen_random_uuid(), 'reading-v0', 3000, 3000, pg_temp.at(w)
  from social.posts s where s.id = post;
  return pg_temp.award(m, post);
end $$;
-- An open or brief view at week w: a reading session that never qualified (0.8 s visible) and a like. No qualification.
create function pg_temp.open(m text, post uuid, w numeric) returns jsonb language plpgsql as $$
begin
  insert into sim.reading_sessions (member_id, post_id, client_request_id, format, rule_version, required_ms, started_at, last_report_at,
                                    reports, visible_ms, covered, outcome, finished_at)
  values (pg_temp.u(m), post, gen_random_uuid(), 'text', 'reading-v0', 3000, pg_temp.at(w), pg_temp.at(w) + interval '1 second',
          1, 800, '[[0, 800]]', 'not_qualified', pg_temp.at(w) + interval '1 second');
  insert into social.likes (user_id, post_id, created_at) values (pg_temp.u(m), post, pg_temp.at(w)) on conflict do nothing;
  return pg_temp.award(m, post);
end $$;
-- n new posts by a creator in week w; the member reads the first `viewed` an hour later (the rest are only opened).
create function pg_temp.burst(m text, creator text, w integer, n integer, viewed integer default null) returns jsonb language plpgsql as $$
declare a jsonb := '[]'; p uuid; t numeric;
begin
  for i in 1..n loop
    t := w + (i - 0.5) * (5.0 / 7) / n;
    p := pg_temp.post(creator, t);
    if i <= coalesce(viewed, n) then
      a := a || jsonb_build_array(pg_temp.view(m, p, t + 1.0 / 168));
    end if;
  end loop;
  return a;
end $$;
create function pg_temp.tot(a jsonb, k text) returns integer language sql immutable as $$
  select coalesce(sum((x ->> k)::integer), 0)::integer from jsonb_array_elements(a) x $$;
create function pg_temp.config(v text, base text, changes jsonb) returns void language sql as $$
  insert into sim.loyalty_configs
  select (jsonb_populate_record(null::sim.loyalty_configs,
            to_jsonb(c) || jsonb_build_object('version', v, 'approved', false, 'created_by', 'test', 'created_at', now(),
                                              'source', 'Test configuration (not approved)') || changes)).*
  from sim.loyalty_configs c where c.version = base $$;
-- Expects an error whose message is m from q (run as the owner, rolled back by the savepoint).
create function pg_temp.refuses(q text, m text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when others then
  return sqlerrm like m;
end $$;

-- ---------------------------------------------------------------------------
-- The state the migration leaves: nothing put in force, nothing approved, the switch off.
do $$
begin
  if (select config_version from sim.loyalty_settings) <> 'loyalty-v0'
     or (select version from sim.loyalty_config_roles where role = 'staging_candidate') <> 'loyalty-eb2'
     or (select version from sim.loyalty_config_roles where role = 'fallback') <> 'loyalty-v0'
     -- The one exception: loyalty-eb2-a, the founder-approved copy of loyalty-eb2 that 20270117000000 adds (D4, founder,
     -- Dec 5, 2026), never in force or designated by it; 650_creator_post_labels.sql proves its values and that it is not used.
     or exists (select 1 from sim.loyalty_configs where approved
                and not (version = 'loyalty-eb2-a' and to_regprocedure('public.app_set_post_labels(uuid, text, text[], text)') is not null))
     or exists (select 1 from sim.loyalty_config_roles where version = 'loyalty-eb2-a')
     or (select enabled from ops.feature_switches where feature = 'clique_loyalty')
     or exists (select 1 from sim.loyalty_control_events)
     or (select c.replacement_cooldown_hours from sim.loyalty_configs c where c.version = 'loyalty-eb2') <> 336
     or (select actor from sim.loyalty_authority_events where kind = 'founder') <> 'founder'
     or exists (select 1 from sim.loyalty_authority_events where kind = 'grant')
     or (select review_by is not null or max_days <> 14 or thresholds_approved from sim.loyalty_emergency) then
    raise exception 'FAIL: loyalty r3: the migration put something in force, approved something or left a delegate';
  end if;
  raise notice 'PASS: loyalty r3: after the migration loyalty-v0 (fallback) is in force, loyalty-eb2 is only the staging candidate, nothing is approved, the switch is off, no control change or delegate is recorded; the founder actor is recorded; the 14 day cooldown and 14 day emergency review limit are configuration';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'l3-' || n || '@example.test', now(), '{}'
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 30) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 170) g) x;
reset role;
update public.profiles p set username = 'l3_' || x.n, display_name = 'L3 ' || x.n
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 30) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 170) g) x where p.id = pg_temp.u(x.n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'l3-test');
select ops.grant_member_access(pg_temp.u(x.n), 'fan', 'l3-test')
from (select lpad(g::text, 4, '0') n from generate_series(2, 30) g union all select lpad(g::text, 4, '0') from generate_series(101, 170) g) x;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(x.n), 'adult-v1', 'test'
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 30) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 170) g) x
on conflict do nothing;
update ops.feature_switches set enabled = true where feature = 'clique_loyalty';

-- ---------------------------------------------------------------------------
-- C. The staging candidate goes in force only by an explicit, authorized, recorded step.
do $$
begin
  if not pg_temp.refuses($q$select ops.set_loyalty_config('loyalty-eb2', 'founder', 'Straight to the candidate')$q$, 'confirmation_required')
     or not pg_temp.refuses($q$update sim.loyalty_settings set config_version = 'loyalty-eb2'$q$, 'loyalty_control_unrecorded')
     or not pg_temp.refuses($q$select ops.set_loyalty_candidate_in_force('founder', 'Wrong phrase', 'put it in force')$q$, 'confirmation_required')
     or not pg_temp.refuses($q$select ops.set_loyalty_candidate_in_force('someone', 'Not the founder', 'PUT loyalty-eb2 IN FORCE')$q$, 'not_authorized')
     or not pg_temp.refuses($q$select ops.set_loyalty_config('loyalty-v0', 'someone', 'Not the founder')$q$, 'not_authorized') then
    raise exception 'FAIL: loyalty r3: the candidate or the configuration could be put in force without the explicit authorized step';
  end if;
  if (select config_version from sim.loyalty_settings) <> 'loyalty-v0' or exists (select 1 from sim.loyalty_control_events) then
    raise exception 'FAIL: loyalty r3: a refused step changed something';
  end if;
  -- A delegate with the emergency scope only cannot change the configuration.
  perform ops.set_loyalty_delegate('founder', 'ops.oncall', 'emergency', 2, 'On call for earning pauses this week');
  if not pg_temp.refuses($q$select ops.set_loyalty_fallback_in_force('ops.oncall', 'Not in scope')$q$, 'not_authorized') then
    raise exception 'FAIL: loyalty r3: an emergency-only delegate changed the configuration';
  end if;
  perform ops.set_loyalty_candidate_in_force('founder', 'Staging validation of EB2 (approved in principle; values not approved)', 'PUT loyalty-eb2 IN FORCE');
  if (select config_version from sim.loyalty_settings) <> 'loyalty-eb2'
     or (select row(setting, value #>> '{}', actor, authority) from sim.loyalty_control_events order by id desc limit 1)
        is distinct from row('config_version'::text, 'loyalty-eb2'::text, 'founder'::text, 'founder'::text)
     or (select approved from sim.loyalty_configs where version = 'loyalty-eb2') then
    raise exception 'FAIL: loyalty r3: the candidate was not put in force and recorded, or it claims approval';
  end if;
  perform ops.set_loyalty_delegate('founder', 'loyalty-r3', 'config', 1, 'Test delegate for configurations');
  perform ops.set_loyalty_fallback_in_force('loyalty-r3', 'Back to the fallback');
  if (select config_version from sim.loyalty_settings) <> 'loyalty-v0'
     or (select authority from sim.loyalty_control_events order by id desc limit 1) <> 'delegate' then
    raise exception 'FAIL: loyalty r3: the delegate could not put the fallback back, or the authority was not recorded';
  end if;
  perform ops.set_loyalty_candidate_in_force('loyalty-r3', 'Staging validation (test)', 'PUT loyalty-eb2 IN FORCE');
  raise notice 'PASS: loyalty r3: loyalty-eb2 goes in force only with ops.set_loyalty_candidate_in_force and the typed phrase PUT loyalty-eb2 IN FORCE, by the founder or a delegate with the config scope, recorded with the authority; ops.set_loyalty_config alone, a direct update, a wrong phrase, an unknown actor and an emergency-only delegate are refused, changing nothing; the fallback goes back the same way';
end $$;

-- ---------------------------------------------------------------------------
-- A. The weekly consistency bonus rests on consistency established before the triggering reading (EB2 in force).
select pg_temp.join_clique(f, c, -0.1) from (values
  ('0002', '0101'), ('0003', '0102'), ('0004', '0103'), ('0005', '0104'), ('0006', '0105'), ('0007', '0106'),
  ('0008', '0107'), ('0009', '0108'), ('0010', '0109'), ('0010', '0110')) v(f, c);

-- A1. Opening or briefly viewing posts, week after week, never earns and never advances status.
do $$
declare r jsonb; p uuid; s uuid; prog jsonb;
begin
  for wk in 0..3 loop
    for i in 1..2 loop
      p := pg_temp.post('0101', wk + i * 0.2);
      r := pg_temp.open('0002', p, wk + i * 0.2 + 0.01);
      if r ->> 'status' <> 'refused' or r ->> 'reason' <> 'not_qualified' or (r ->> 'recorded')::boolean or (r ->> 'total')::int <> 0 then
        raise exception 'FAIL: loyalty r3: A1: an open earned or was recorded: %', r;
      end if;
    end loop;
  end loop;
  if exists (select 1 from sim.loyalty_awards where member_id = pg_temp.u('0002')) then
    raise exception 'FAIL: loyalty r3: A1: an award was recorded for opens';
  end if;
  -- Week 4: the first qualified reading earns base only (still Connected); no bonus for four weeks of opens.
  r := pg_temp.view('0002', pg_temp.post('0101', 4.2), 4.21);
  if r ->> 'status' <> 'issued' or (r ->> 'base')::int <> 4 or (r ->> 'bonus')::int <> 0 or r #>> '{boost,status}' <> 'building'
     or r #>> '{boost,bonus_state}' <> 'not_unlocked' or (r #>> '{boost,basis,credits}')::int <> 0 or (r #>> '{progress,credits}')::int <> 0 then
    raise exception 'FAIL: loyalty r3: A1: opens advanced the status: %', r;
  end if;
  -- And now, a real session opened and closed after under a second, through the member's own calls.
  update ops.feature_switches set enabled = true where feature = 'reading_sessions';
  insert into social.posts (author_id, body) values (pg_temp.u('0101'), 'A post opened briefly') returning id into p;
  s := (pg_temp.call('0002', format('select public.app_reading_session_start(%L, %L)', p, gen_random_uuid())) ->> 'session')::uuid;
  update sim.reading_sessions set started_at = now() - interval '2 seconds' where id = s;
  r := pg_temp.call('0002', format('select public.app_reading_session_end(%L, %L, %L)', s, gen_random_uuid(), '[[0, 900]]'));
  if (r ->> 'qualified')::boolean is true or exists (select 1 from sim.reading_qualifications where member_id = pg_temp.u('0002') and post_id = p) then
    raise exception 'FAIL: loyalty r3: A1: a brief real view qualified: %', r;
  end if;
  r := pg_temp.award('0002', p);
  prog := pg_temp.call('0002', 'select public.app_loyalty_summary()') -> 'creators' -> 0 -> 'progress';
  if r ->> 'reason' <> 'not_qualified' or (r ->> 'recorded')::boolean or exists (select 1 from sim.loyalty_awards where post_id = p)
     or (prog ->> 'credits')::int <> 0 or prog ->> 'status' <> 'building' then
    raise exception 'FAIL: loyalty r3: A1: a brief real view earned or advanced progress: % %', r, prog;
  end if;
  update ops.feature_switches set enabled = false where feature = 'reading_sessions';
  raise notice 'PASS: loyalty r3: A1 opens and brief views (sessions that never qualified, likes), four weeks of them, earn nothing, record nothing and advance nothing: the first qualified reading afterwards is base 4 at Connected with no bonus; a real session closed after 0.9 s does not qualify and earns nothing';
end $$;

-- A2. A qualified reading of an old post, or of a post from before the creator joined the Clique, earns and credits nothing.
do $$
declare r jsonb; old_post uuid; before_join uuid;
begin
  old_post := pg_temp.post('0102', 1.1);
  r := pg_temp.view('0003', old_post, 3.2);
  if r ->> 'status' <> 'not_awarded' or r ->> 'reason' <> 'not_new_content' or (r ->> 'total')::int <> 0 then
    raise exception 'FAIL: loyalty r3: A2: a reading of an old post earned: %', r;
  end if;
  r := pg_temp.view('0003', pg_temp.post('0102', 3.3), 3.31);
  if (r ->> 'bonus')::int <> 0 or r #>> '{boost,status}' <> 'building' or (r #>> '{progress,credits}')::int <> 0 then
    raise exception 'FAIL: loyalty r3: A2: the old post''s reading established consistency: %', r;
  end if;
  before_join := pg_temp.post('0111', 5.0);
  perform pg_temp.join_clique('0003', '0111', 5.1);
  r := pg_temp.view('0003', before_join, 5.2);
  if r ->> 'reason' <> 'posted_before_clique' or (r ->> 'total')::int <> 0 then
    raise exception 'FAIL: loyalty r3: A2: a post from before the Clique earned: %', r;
  end if;
  r := pg_temp.view('0003', pg_temp.post('0111', 6.2), 6.21);
  if (r ->> 'bonus')::int <> 0 or r #>> '{boost,status}' <> 'building' then
    raise exception 'FAIL: loyalty r3: A2: a pre-Clique post''s reading established consistency: %', r;
  end if;
  raise notice 'PASS: loyalty r3: A2 a qualified reading of a post outside the new content window (not_new_content) or published before the creator joined the Clique (posted_before_clique) earns nothing and credits no week: the next week starts at Connected with no bonus';
end $$;

-- A3. The first ever week earns no bonus, however much is read; the next week pays +4 (Boost after one credited week).
do $$
declare a jsonb; r jsonb;
begin
  a := pg_temp.burst('0004', '0103', 0, 4);
  if pg_temp.tot(a, 'bonus') <> 0 or pg_temp.tot(a, 'base') <> 16
     or exists (select 1 from jsonb_array_elements(a) x where x #>> '{boost,status}' <> 'building') then
    raise exception 'FAIL: loyalty r3: A3: the first week earned a bonus: %', a;
  end if;
  r := pg_temp.burst('0004', '0103', 1, 1) -> 0;
  if (r ->> 'bonus')::int <> 4 or r #>> '{boost,status}' <> 'introductory' or (r #>> '{boost,basis,credits}')::int <> 1
     or r ->> 'explanation_key' <> 'earned_with_points_boost' then
    raise exception 'FAIL: loyalty r3: A3: the week after one credited week: %', r;
  end if;
  raise notice 'PASS: loyalty r3: A3 the first ever week with a creator earns base only (4 readings, 16 base, no bonus, Connected); the first eligible reading of the next week pays the +4 weekly Points boost (Boost after one credited week), resting on 1 credited week';
end $$;

-- A4. One late reading never pays the bonus for the credit it creates.
do $$
declare r jsonb; p1 uuid;
begin
  p1 := pg_temp.post('0104', 0.9);
  -- Nothing read in week 0; in week 1 the member reads week 0's post (late, within its 168 hour window).
  r := pg_temp.view('0005', p1, 1.1);
  if r ->> 'status' <> 'issued' or (r ->> 'base')::int <> 4 or (r ->> 'bonus')::int <> 0 or r #>> '{boost,status}' <> 'building'
     or (r #>> '{boost,basis,credits}')::int <> 0 or (r #>> '{progress,credits}')::int <> 1 or r #>> '{progress,readings}' <> 'up_to_and_including' then
    raise exception 'FAIL: loyalty r3: A4: the late reading paid the bonus for its own credit: %', r;
  end if;
  -- Week 0 is now credited by that earlier reading: the next eligible reading pays the boost.
  r := pg_temp.view('0005', pg_temp.post('0104', 1.2), 1.25);
  if (r ->> 'bonus')::int <> 4 or (r #>> '{boost,basis,credits}')::int <> 1 then
    raise exception 'FAIL: loyalty r3: A4: the following reading: %', r;
  end if;
  raise notice 'PASS: loyalty r3: A4 a single late reading of last week''s post earns base only: the week it credits shows in the member''s progress (1 credit) but the bonus rests only on readings before it (0); the next eligible reading pays +4';
end $$;

-- A5. A reading held for review, declined, or refused for a confirmed finding establishes nothing.
do $$
declare r jsonb; sig bigint; held bigint;
begin
  sig := (pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_signal(%L, %L, null, null, %L))', 'automation', pg_temp.u('0006'), 'Scripted-looking sessions')) #>> '{}')::bigint;
  r := pg_temp.view('0006', pg_temp.post('0105', 0.3), 0.31);
  held := (r ->> 'award')::bigint;
  if r ->> 'status' <> 'pending_review' then
    raise exception 'FAIL: loyalty r3: A5: the strong signal did not hold: %', r;
  end if;
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_resolve_signal(%s, %L, %L))', sig, 'cleared', 'Checked: a genuine member'));
  r := pg_temp.view('0006', pg_temp.post('0105', 1.3), 1.31);
  if r ->> 'status' <> 'issued' or (r ->> 'bonus')::int <> 0 or r #>> '{boost,status}' <> 'building' then
    raise exception 'FAIL: loyalty r3: A5: a held reading established consistency: %', r;
  end if;
  -- Released: the reading now counts, and the next eligible reading of the week pays the boost.
  perform pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', held, 'release', 'Genuine reading'));
  r := pg_temp.view('0006', pg_temp.post('0105', 1.4), 1.41);
  if (r ->> 'bonus')::int <> 4 then
    raise exception 'FAIL: loyalty r3: A5: the released reading did not count: %', r;
  end if;
  -- Declined: never counts. Member 0007 is held in week 0, declined, then reads in week 1.
  sig := (pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_signal(%L, %L, null, null, %L))', 'automation', pg_temp.u('0007'), 'Scripted sessions')) #>> '{}')::bigint;
  held := (pg_temp.view('0007', pg_temp.post('0106', 0.3), 0.31) ->> 'award')::bigint;
  perform pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', held, 'decline', 'Automation confirmed for this reading'));
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_resolve_signal(%s, %L, %L))', sig, 'cleared', 'Closed after the decision'));
  r := pg_temp.view('0007', pg_temp.post('0106', 1.3), 1.31);
  if (r ->> 'bonus')::int <> 0 or r #>> '{boost,status}' <> 'building' then
    raise exception 'FAIL: loyalty r3: A5: a declined reading established consistency: %', r;
  end if;
  -- Confirmed finding: the award is refused (integrity_confirmed) and the reading counts for nothing.
  sig := (pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_signal(%L, null, %L, null, %L))', 'coordinated_farming', pg_temp.u('0107'), 'Farming ring')) #>> '{}')::bigint;
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_resolve_signal(%s, %L, %L))', sig, 'confirmed', 'Confirmed farming'));
  r := pg_temp.view('0008', pg_temp.post('0107', 0.3), 0.31);
  if r ->> 'reason' <> 'integrity_confirmed' or (r ->> 'total')::int <> 0
     or sim.loyalty_qualification_counts(pg_temp.u('0008'), (r ->> 'post')::uuid) then
    raise exception 'FAIL: loyalty r3: A5: a confirmed finding earned or counted: %', r;
  end if;
  raise notice 'PASS: loyalty r3: A5 a reading held for an integrity review establishes no consistency until released (then the boost follows), a declined one never does, and a reading refused for a confirmed finding earns nothing and counts for nothing';
end $$;

-- A6 and A7. A week after time away: within grace the boost is kept; beyond grace it decays to Connected (no bonus).
do $$
declare r jsonb; wk int;
begin
  -- 0009: four credited weeks (Boost Plus), two weeks away from Splitpost while the creator posts, back in week 6.
  for wk in 0..3 loop perform pg_temp.burst('0009', '0108', wk, 2); end loop;
  for wk in 4..5 loop perform pg_temp.burst('0009', '0108', wk, 2, 0); end loop;
  r := pg_temp.burst('0009', '0108', 6, 1) -> 0;
  if (r ->> 'bonus')::int <> 10 or r #>> '{boost,status}' <> 'boosted' or (r #>> '{progress,paused_periods}')::int < 1 or (r #>> '{progress,misses_in_window}')::int <> 0 then
    raise exception 'FAIL: loyalty r3: A6: time away within grace cost the boost: %', r;
  end if;
  -- 0010: four credited weeks with 0109, then seven weeks away from 0109 (two paused, then misses past the grace of 2 in 6).
  -- Meanwhile 0010 keeps reading 0110, so only the first absence weeks with nothing read anywhere are paused.
  for wk in 0..3 loop perform pg_temp.burst('0010', '0109', wk, 2); end loop;
  for wk in 4..10 loop perform pg_temp.burst('0010', '0109', wk, 2, 0); end loop;
  r := pg_temp.burst('0010', '0109', 11, 1) -> 0;
  if (r ->> 'bonus')::int <> 0 or r #>> '{boost,status}' <> 'building' or (r ->> 'base')::int <> 4
     or (r #>> '{boost,basis,credits}')::int <> 0 or r ->> 'explanation_key' <> 'earned_base_points' then
    raise exception 'FAIL: loyalty r3: A7: beyond grace a bonus was still paid: %', r;
  end if;
  -- A newly credited week brings Boost (and its bonus) back.
  -- Newly credited weeks bring Boost (and its +4) back once the misses leave the window; never Boost Plus at once.
  wk := 12;
  loop
    r := pg_temp.burst('0010', '0109', wk, 2) -> 0;
    exit when (r ->> 'bonus')::int > 0 or wk >= 18;
    wk := wk + 1;
  end loop;
  if (r ->> 'bonus')::int <> 4 or r #>> '{boost,status}' <> 'introductory' then
    raise exception 'FAIL: loyalty r3: A7: newly credited weeks did not bring Boost back (week %): %', wk, r;
  end if;
  raise notice 'PASS: loyalty r3: A6 after two weeks away (paused or within grace, no miss) the first reading back pays +10 (Boost Plus kept); A7 after seven weeks away (two paused, then misses beyond the grace of 2 in 6, each costing 2 credits) the first reading back earns base 4 only at Connected, and newly credited weeks bring Boost (+4) back, never Boost Plus at once';
end $$;

-- ---------------------------------------------------------------------------
-- B. The 14 day replacement cooldown and its safety exceptions (3 earning slots for the test; 14 days as in EB2).
select pg_temp.config('l3-slots', 'loyalty-eb2', '{"max_earning_creators": 3}');
select ops.set_loyalty_config('l3-slots', 'loyalty-r3', 'Test: 3 earning slots');

-- One member per case: three Clique creators from week -0.1, then one removal and a replacement.
create function pg_temp.slot_case(m text, a text, b text, c text) returns void language sql as $$
  select pg_temp.join_clique(m, x, -0.1) from unnest(array[a, b, c]) x $$;
-- The replacement's first reading at week w (a new post an hour before).
create function pg_temp.first(m text, creator text, w numeric) returns jsonb language sql as $$
  select pg_temp.view(m, pg_temp.post(creator, w - 1.0 / 168), w) $$;
do $$
declare r jsonb;
begin
  -- B1. An ordinary removal cools a slot for 14 days (next_slot_at), then the replacement earns.
  perform pg_temp.slot_case('0011', '0121', '0122', '0123');
  perform pg_temp.remove('0011', '0121', 1);
  perform pg_temp.join_clique('0011', '0124', 1.1);
  r := pg_temp.first('0011', '0124', 1.2);
  if r ->> 'reason' <> 'clique_slot_cooling' or (r ->> 'next_slot_at')::timestamptz <> pg_temp.at(3) or (r ->> 'total')::int <> 0 then
    raise exception 'FAIL: loyalty r3: B1 ordinary removal: %', r;
  end if;
  r := pg_temp.first('0011', '0124', 2.95);
  if r ->> 'reason' <> 'clique_slot_cooling' then
    raise exception 'FAIL: loyalty r3: B1 a day before the 14 days: %', r;
  end if;
  r := pg_temp.first('0011', '0124', 3.01);
  if r ->> 'status' <> 'issued' then
    raise exception 'FAIL: loyalty r3: B1 after 14 days: %', r;
  end if;
  -- B2. Unfollowing cools the same way.
  perform pg_temp.slot_case('0012', '0125', '0126', '0127');
  perform pg_temp.remove('0012', '0125', 1, 'unfollowed');
  perform pg_temp.join_clique('0012', '0128', 1.1);
  if pg_temp.first('0012', '0128', 1.2) ->> 'reason' <> 'clique_slot_cooling' then
    raise exception 'FAIL: loyalty r3: B2 an unfollow did not cool';
  end if;
  -- B3. A mute is not a removal: the muted creator keeps the slot, and a fourth creator is beyond the slots.
  perform pg_temp.slot_case('0013', '0129', '0130', '0131');
  insert into social.mutes (member_id, creator_id, muted_at) values (pg_temp.u('0013'), pg_temp.u('0129'), pg_temp.at(1));
  perform pg_temp.join_clique('0013', '0132', 1.1);
  if pg_temp.first('0013', '0132', 1.2) ->> 'reason' <> 'beyond_clique_limit' or pg_temp.first('0013', '0129', 1.3) ->> 'status' <> 'issued' then
    raise exception 'FAIL: loyalty r3: B3 a mute freed a slot or stopped earning';
  end if;
  raise notice 'PASS: loyalty r3: B1 to B3 an ordinary removal or unfollow cools one earning slot for 14 days (336 hours, configuration, not approved): the replacement waits until next_slot_at and earns after it; a mute is not a removal, keeps its slot and does not free one';
end $$;

do $$
declare r jsonb; a jsonb;
begin
  -- B4. The member blocks the creator (the removal is the block): no cooldown.
  perform pg_temp.slot_case('0014', '0133', '0134', '0135');
  insert into social.blocks (blocker_id, blocked_id, blocked_at) values (pg_temp.u('0014'), pg_temp.u('0133'), pg_temp.at(1));
  insert into social.block_events (blocker_id, blocked_id, action, occurred_at) values (pg_temp.u('0014'), pg_temp.u('0133'), 'blocked', pg_temp.at(1));
  perform pg_temp.remove('0014', '0133', 1, 'blocked');
  perform pg_temp.join_clique('0014', '0136', 1.1);
  r := pg_temp.first('0014', '0136', 1.2);
  if r ->> 'status' <> 'issued' then
    raise exception 'FAIL: loyalty r3: B4 the member''s block cooled a slot: %', r;
  end if;
  -- B5. The creator blocks the member: no cooldown.
  perform pg_temp.slot_case('0015', '0137', '0138', '0139');
  insert into social.blocks (blocker_id, blocked_id, blocked_at) values (pg_temp.u('0137'), pg_temp.u('0015'), pg_temp.at(1));
  insert into social.block_events (blocker_id, blocked_id, action, occurred_at) values (pg_temp.u('0137'), pg_temp.u('0015'), 'blocked', pg_temp.at(1));
  perform pg_temp.remove('0015', '0137', 1, 'blocked');
  perform pg_temp.join_clique('0015', '0140', 1.1);
  if pg_temp.first('0015', '0140', 1.2) ->> 'status' <> 'issued' then
    raise exception 'FAIL: loyalty r3: B5 the creator''s block cooled a slot';
  end if;
  -- B6. The member reports the creator at the removal: no cooldown.
  perform pg_temp.slot_case('0016', '0141', '0142', '0143');
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, created_at)
  values (pg_temp.u('0016'), 'profile', pg_temp.u('0141'), pg_temp.u('0141'), 'harassment', false, pg_temp.at(1) - interval '2 hours');
  perform pg_temp.remove('0016', '0141', 1);
  perform pg_temp.join_clique('0016', '0144', 1.1);
  if pg_temp.first('0016', '0144', 1.2) ->> 'status' <> 'issued' then
    raise exception 'FAIL: loyalty r3: B6 the member''s report cooled a slot';
  end if;
  -- B7. The creator is suspended: no cooldown.
  perform pg_temp.slot_case('0017', '0145', '0146', '0147');
  insert into ops.enforcements (member_id, level, reason, starts_at, ends_at) values (pg_temp.u('0145'), 'suspension', 'spam', pg_temp.at(0.9), null);
  perform pg_temp.remove('0017', '0145', 1);
  perform pg_temp.join_clique('0017', '0148', 1.1);
  if pg_temp.first('0017', '0148', 1.2) ->> 'status' <> 'issued' then
    raise exception 'FAIL: loyalty r3: B7 the creator''s suspension cooled a slot';
  end if;
  raise notice 'PASS: loyalty r3: B4 to B7 every safety exception costs no slot: the member blocking the creator, the creator blocking the member, the member reporting the creator at the removal, and the creator''s suspension; the replacement earns at once';
end $$;

do $$
declare r jsonb; a jsonb := '[]'; gone text; added text;
begin
  -- B8. A report made long after (or long before) the removal is not its reason: the slot cools.
  perform pg_temp.slot_case('0018', '0149', '0150', '0151');
  perform pg_temp.remove('0018', '0149', 1);
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, created_at)
  values (pg_temp.u('0018'), 'profile', pg_temp.u('0149'), pg_temp.u('0149'), 'other', false, pg_temp.at(1.5));
  perform pg_temp.join_clique('0018', '0152', 1.6);
  if pg_temp.first('0018', '0152', 1.7) ->> 'reason' <> 'clique_slot_cooling' then
    raise exception 'FAIL: loyalty r3: B8 a later report erased a cooldown';
  end if;
  perform pg_temp.slot_case('0019', '0153', '0154', '0155');
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, created_at)
  values (pg_temp.u('0019'), 'profile', pg_temp.u('0153'), pg_temp.u('0153'), 'other', false, pg_temp.at(0.2));
  perform pg_temp.remove('0019', '0153', 1);
  perform pg_temp.join_clique('0019', '0156', 1.1);
  if pg_temp.first('0019', '0156', 1.2) ->> 'reason' <> 'clique_slot_cooling' then
    raise exception 'FAIL: loyalty r3: B8 an old report erased a cooldown';
  end if;
  -- B9. Report and remove A, earn with D, then add A back: the removal was not for safety after all, so D's slot cools.
  perform pg_temp.slot_case('0020', '0157', '0158', '0159');
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, created_at)
  values (pg_temp.u('0020'), 'profile', pg_temp.u('0157'), pg_temp.u('0157'), 'other', false, pg_temp.at(5));
  perform pg_temp.remove('0020', '0157', 5);
  perform pg_temp.join_clique('0020', '0160', 5.1);
  if pg_temp.first('0020', '0160', 5.2) ->> 'status' <> 'issued' then
    raise exception 'FAIL: loyalty r3: B9 the report did not exempt the removal';
  end if;
  perform pg_temp.join_clique('0020', '0157', 5.3);
  r := pg_temp.first('0020', '0160', 5.4);
  if r ->> 'reason' <> 'clique_slot_cooling' or (r ->> 'next_slot_at')::timestamptz <> pg_temp.at(7)
     or pg_temp.first('0020', '0157', 5.5) ->> 'reason' <> 'beyond_clique_limit' then
    raise exception 'FAIL: loyalty r3: B9 adding the reported creator back kept the exemption: %', r;
  end if;
  -- B10. At most 3 member-initiated safety removals in 30 days cost no slot: the fourth cools.
  perform pg_temp.slot_case('0021', '0161', '0162', '0163');
  for i in 0..3 loop
    gone := (array['0161', '0164', '0165', '0166'])[i + 1];
    added := (array['0164', '0165', '0166', '0167'])[i + 1];
    insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, created_at)
    values (pg_temp.u('0021'), 'profile', pg_temp.u(gone), pg_temp.u(gone), 'other', false, pg_temp.at(8 + i * 0.2));
    perform pg_temp.remove('0021', gone, 8 + i * 0.2);
    perform pg_temp.join_clique('0021', added, 8 + i * 0.2 + 0.05);
    a := a || jsonb_build_array(pg_temp.first('0021', added, 8 + i * 0.2 + 0.1));
  end loop;
  if a -> 0 ->> 'status' <> 'issued' or a -> 1 ->> 'status' <> 'issued' or a -> 2 ->> 'status' <> 'issued'
     or a -> 3 ->> 'reason' <> 'clique_slot_cooling' then
    raise exception 'FAIL: loyalty r3: B10 more than 3 safety removals in 30 days kept cycling slots: %', a;
  end if;
  raise notice 'PASS: loyalty r3: B8 to B10 the safety exceptions cannot cycle slots: a report made a week after or before the removal is not its reason (the slot cools); reporting and removing a creator, earning with a replacement, then adding the creator back turns the removal ordinary (the replacement''s slot cools from the removal, the creator is beyond the slots); the fourth member-initiated safety removal in 30 days cools like an ordinary one';
end $$;

-- B11. End to end at the current time: a real block, a real Clique add and a real qualifying reading session.
do $$
declare r jsonb; p uuid; s uuid;
begin
  perform pg_temp.slot_case('0022', '0168', '0169', '0170');
  r := pg_temp.call('0022', format('select to_jsonb(public.app_block(%L))', pg_temp.u('0168')));
  if r ->> 'error' is not null or not exists (select 1 from social.clique_members where fan_id = pg_temp.u('0022') and creator_id = pg_temp.u('0168') and removal_reason = 'blocked') then
    raise exception 'FAIL: loyalty r3: B11 the block: %', r;
  end if;
  insert into social.follows (follower_id, creator_id) values (pg_temp.u('0022'), pg_temp.u('0131')) on conflict do nothing;
  r := pg_temp.call('0022', format('select to_jsonb(public.app_clique_add(%L))', pg_temp.u('0131')));
  if r ->> 'error' is not null then
    raise exception 'FAIL: loyalty r3: B11 the Clique add: %', r;
  end if;
  update ops.feature_switches set enabled = true where feature = 'reading_sessions';
  insert into social.posts (author_id, body) values (pg_temp.u('0131'), 'A fresh post read in full right after the block') returning id into p;
  s := (pg_temp.call('0022', format('select public.app_reading_session_start(%L, %L)', p, gen_random_uuid())) ->> 'session')::uuid;
  update sim.reading_sessions set started_at = now() - interval '12 seconds' where id = s;
  r := pg_temp.call('0022', format('select public.app_reading_session_report(%L, %L, %L)', s, gen_random_uuid(), '[[0, 11000]]'));
  r := pg_temp.award('0022', p);
  update ops.feature_switches set enabled = false where feature = 'reading_sessions';
  if r ->> 'status' <> 'issued' or (r ->> 'base')::int <> 4 then
    raise exception 'FAIL: loyalty r3: B11 the replacement after a real block did not earn: %', r;
  end if;
  raise notice 'PASS: loyalty r3: B11 end to end: the member blocks a Clique creator (app_block), adds another (app_clique_add) and a real reading session qualifies: the replacement earns at once (the block costs no slot)';
end $$;
select ops.set_loyalty_candidate_in_force('loyalty-r3', 'Back to the candidate (test)', 'PUT loyalty-eb2 IN FORCE');

-- ---------------------------------------------------------------------------
-- D. Emergency controls: founder or delegate, audited, time limited, accurately communicated.
do $$
declare r jsonb; ev record; p uuid; before jsonb;
begin
  if not pg_temp.refuses($q$select ops.set_loyalty_emergency('someone', 'Not authorized', true, false, null, null)$q$, 'not_authorized')
     or not pg_temp.refuses($q$update sim.loyalty_emergency set earning_paused = true$q$, 'loyalty_control_unrecorded')
     or not pg_temp.refuses($q$select ops.set_loyalty_delegate('ops.oncall', 'ops.helper', 'emergency', 1, 'Passing it on')$q$, 'not_authorized')
     or not pg_temp.refuses($q$select ops.set_loyalty_delegate('founder', 'ops.long', 'emergency', 91, 'Too long')$q$, 'invalid_request')
     or not pg_temp.refuses($q$select ops.set_loyalty_emergency_until('founder', 'Too far', true, false, null, null, now() + interval '15 days')$q$, 'invalid_review_date')
     or not pg_temp.refuses($q$select ops.set_loyalty_emergency_until('founder', 'In the past', true, false, null, null, now() - interval '1 minute')$q$, 'invalid_review_date')
     or not pg_temp.refuses($q$select ops.set_loyalty_emergency('founder', '', true, false, null, null)$q$,
                            'new row for relation "loyalty_control_events" violates check constraint "loyalty_control_events_reason_check"') then
    raise exception 'FAIL: loyalty r3: D an emergency control or a delegation was accepted without authority, a reason or a valid review date';
  end if;
  if (select earning_paused or bonus_paused from sim.loyalty_emergency) or exists (select 1 from sim.loyalty_control_events where setting = 'emergency') then
    raise exception 'FAIL: loyalty r3: D a refused emergency step changed something';
  end if;
  -- An expired delegation and a revoked one are refused.
  insert into sim.loyalty_authority_events (kind, actor, scope, expires_at, by_actor, reason, created_at)
  values ('grant', 'ops.expired', 'emergency', now() - interval '1 day', 'founder', 'Expired delegation', now() - interval '3 days');
  perform ops.set_loyalty_delegate('founder', 'ops.revoked', 'emergency', 5, 'To be revoked');
  perform ops.set_loyalty_delegate_revoked('founder', 'ops.revoked', 'No longer on call');
  if not pg_temp.refuses($q$select ops.set_loyalty_emergency('ops.expired', 'Expired', true, false, null, null)$q$, 'not_authorized')
     or not pg_temp.refuses($q$select ops.set_loyalty_emergency('ops.revoked', 'Revoked', true, false, null, null)$q$, 'not_authorized') then
    raise exception 'FAIL: loyalty r3: D an expired or revoked delegate paused earning';
  end if;

  -- The on-call delegate pauses earning (review in 3 days): recorded with the authority and the review date.
  select balance from (select (pg_temp.call('0004', 'select public.app_points_balance()') ->> 'balance') as balance) x into before;
  perform ops.set_loyalty_emergency_until('ops.oncall', 'Issuance above the simulated budget: pause while the founder reviews', true, false, null, null,
                                          now() + interval '3 days');
  select * into ev from sim.loyalty_control_events order by id desc limit 1;
  if ev.actor <> 'ops.oncall' or ev.authority <> 'delegate' or ev.setting <> 'emergency' or (ev.value ->> 'review_by')::timestamptz <> now() + interval '3 days'
     or (select review_by from sim.loyalty_emergency) <> now() + interval '3 days' then
    raise exception 'FAIL: loyalty r3: D the pause was not recorded with its authority and review date: %', to_jsonb(ev);
  end if;
  r := pg_temp.call('0004', 'select public.app_loyalty_summary()');
  if r ->> 'earning_status' <> 'earning_paused' or r ->> 'earning_status_explanation_key' <> 'earning_paused'
     or (r ->> 'earning_status_review_by')::timestamptz <> now() + interval '3 days' then
    raise exception 'FAIL: loyalty r3: D the member does not see the actual status: %', r;
  end if;
  p := pg_temp.post('0103', 29.5);
  r := pg_temp.view('0004', p, 29.51);
  if r ->> 'status' <> 'not_awarded' or r ->> 'reason' <> 'earning_paused' or r ->> 'explanation_key' <> 'earning_paused' or (r ->> 'pending')::boolean
     or (r ->> 'pending_points')::int <> 0 or (pg_temp.call('0004', 'select public.app_points_balance()') ->> 'balance') <> before #>> '{}' then
    raise exception 'FAIL: loyalty r3: D under the pause: %', r;
  end if;
  -- The pause set by ops.set_loyalty_emergency (no date given) gets the longest review date, 14 days.
  perform ops.set_loyalty_emergency('founder', 'The founder takes over the pause', true, false, null, null);
  if (select review_by from sim.loyalty_emergency) <> now() + interval '14 days'
     or (select (value ->> 'review_by')::timestamptz from sim.loyalty_control_events order by id desc limit 1) <> now() + interval '14 days' then
    raise exception 'FAIL: loyalty r3: D a pause without a date did not get the 14 day limit';
  end if;
  -- On its review date the pause lapses: the engine and the member see earning again (simulated by moving the date).
  alter table sim.loyalty_emergency disable trigger loyalty_emergency_guard;
  update sim.loyalty_emergency set review_by = now() - interval '1 second';
  alter table sim.loyalty_emergency enable trigger loyalty_emergency_guard;
  r := pg_temp.call('0004', 'select public.app_loyalty_summary()');
  if r ->> 'earning_status' <> 'earning' or r -> 'earning_status_review_by' <> 'null'::jsonb
     or (sim.loyalty_emergency_effective()).earning_paused
     or not (pg_temp.call('0001', 'select public.app_founder_loyalty_overview()') #>> '{emergency,earning_paused}')::boolean
     or (pg_temp.call('0001', 'select public.app_founder_loyalty_overview()') #>> '{emergency_effective,earning_paused}')::boolean then
    raise exception 'FAIL: loyalty r3: D the lapsed pause still applies: %', r;
  end if;
  r := pg_temp.view('0004', pg_temp.post('0103', 29.6), 29.61);
  if r ->> 'status' <> 'issued' then
    raise exception 'FAIL: loyalty r3: D after the lapse: %', r;
  end if;
  perform ops.set_loyalty_emergency('founder', 'Controls off', false, false, null, null);
  if (select review_by from sim.loyalty_emergency) is not null
     or (select count(*) from sim.loyalty_control_events where setting = 'emergency' and authority is not null and char_length(reason) >= 3) <> 3 then
    raise exception 'FAIL: loyalty r3: D the audit trail is incomplete';
  end if;
  raise notice 'PASS: loyalty r3: D emergency controls: an unknown actor, an expired or revoked delegate, a delegate passing it on, a 91 day delegation, a missing reason, a direct update and a review date in the past or past 14 days are all refused, changing nothing; the on-call delegate''s pause is recorded with actor, authority, reason and review date; the member sees earning paused with the review date, the reading is not earned and nothing is pending; a pause without a date gets 14 days; on its date the pause lapses for the engine and the member while the founder overview shows both states';
end $$;

-- ---------------------------------------------------------------------------
-- E. Review holds resolve on their due date, once.
do $$
declare r jsonb; a1 bigint; a2 bigint; sig bigint; bal_before int; n int;
begin
  -- Two holds: member 0023 (a strong signal later cleared) and member 0024 (a signal later confirmed).
  perform pg_temp.join_clique('0023', '0111', -0.1);
  perform pg_temp.join_clique('0024', '0112', -0.1);
  sig := (pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_signal(%L, %L, null, null, %L))', 'account_integrity', pg_temp.u('0023'), 'Check the account')) #>> '{}')::bigint;
  a1 := (pg_temp.view('0023', pg_temp.post('0111', 29.2), 29.21) ->> 'award')::bigint;
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_resolve_signal(%s, %L, %L))', sig, 'cleared', 'Nothing found'));
  sig := (pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_signal(%L, %L, null, null, %L))', 'automation', pg_temp.u('0024'), 'Automation suspected')) #>> '{}')::bigint;
  a2 := (pg_temp.view('0024', pg_temp.post('0112', 29.2), 29.21) ->> 'award')::bigint;
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_resolve_signal(%s, %L, %L))', sig, 'confirmed', 'Automation confirmed'));
  if sim.loyalty_award_state(a1) <> 'pending_review' or sim.loyalty_award_state(a2) <> 'pending_review' then
    raise exception 'FAIL: loyalty r3: E the holds were not pending';
  end if;
  -- Before the due date nothing changes.
  if sim.loyalty_expire_holds(null) <> 0 then
    raise exception 'FAIL: loyalty r3: E a hold resolved before its due date';
  end if;
  -- The due dates pass (simulated by moving them).
  alter table sim.loyalty_awards disable trigger loyalty_awards_append_only;
  update sim.loyalty_awards set review_due_at = now() - interval '1 second' where id in (a1, a2);
  alter table sim.loyalty_awards enable trigger loyalty_awards_append_only;
  bal_before := (pg_temp.call('0023', 'select public.app_points_balance()') ->> 'balance')::int;
  -- Member 0023's next award resolves their own overdue hold first.
  r := pg_temp.view('0023', pg_temp.post('0111', 29.3), 29.31);
  if sim.loyalty_award_state(a1) <> 'issued' or (pg_temp.call('0023', 'select public.app_points_balance()') ->> 'balance')::int <> bal_before + 4 + 4
     or sim.loyalty_award_state(a2) <> 'pending_review' then
    raise exception 'FAIL: loyalty r3: E the member''s overdue hold was not released on their next award: % %', sim.loyalty_award_state(a1), r;
  end if;
  -- The scheduled step resolves the rest: a confirmed finding declines.
  n := sim.loyalty_expire_holds(null);
  if n <> 1 or sim.loyalty_award_state(a2) <> 'rejected'
     or (select actor from sim.loyalty_ledger where award_id = a2 and reverses is not null) <> 'engine'
     or (select count(*) from sim.loyalty_ledger where award_id in (a1, a2) and reverses is not null) <> 2
     or sim.loyalty_expire_holds(null) <> 0 then
    raise exception 'FAIL: loyalty r3: E the scheduled step did not decline the confirmed hold once (%)', n;
  end if;
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', a1, 'decline', 'Too late'));
  if r ->> 'error' <> 'not_found' or (sim.loyalty_reconcile() ->> 'ok')::boolean is not true then
    raise exception 'FAIL: loyalty r3: E a resolved hold was decided twice, or the balance does not reconcile: %', r;
  end if;
  r := pg_temp.award('0023', (select post_id from sim.loyalty_awards where id = a1));
  if r ->> 'status' <> 'issued' or r #>> '{review,status}' <> 'released' then
    raise exception 'FAIL: loyalty r3: E the member does not see the release: %', r;
  end if;
  raise notice 'PASS: loyalty r3: E a review hold past its due date resolves once: released (points confirmed) when no finding was confirmed, on the member''s next award; declined when a finding was confirmed, by the scheduled step; the engine is the recorded actor, a later founder decision finds nothing to decide, the member sees released, and the balance reconciles';
end $$;

-- ---------------------------------------------------------------------------
-- F. No configuration can make reciprocity, pair concentration or volume hold on its own.
do $$
declare r jsonb;
begin
  if not pg_temp.refuses($q$select pg_temp.config('l3-bad-1', 'loyalty-eb2', '{"integrity_strong_kinds": ["reciprocal_engagement"]}')$q$,
                         'new row for relation "loyalty_configs" violates check constraint "loyalty_configs_%"')
     or not pg_temp.refuses($q$select pg_temp.config('l3-bad-2', 'loyalty-eb2', '{"integrity_strong_kinds": ["consumption_velocity"]}')$q$,
                            'new row for relation "loyalty_configs" violates check constraint "loyalty_configs_%"')
     or not pg_temp.refuses($q$select pg_temp.config('l3-bad-3', 'loyalty-eb2', '{"integrity_signal_families": {"consumption_velocity": "volume", "reciprocal_engagement": "relationship"}}')$q$,
                            'new row for relation "loyalty_configs" violates check constraint "loyalty_configs_never_alone"')
     or not pg_temp.refuses($q$select pg_temp.config('l3-bad-4', 'loyalty-eb2', '{"integrity_signal_families": {"reciprocal_engagement": "relationship", "pair_concentration": "pair"}}')$q$,
                            'new row for relation "loyalty_configs" violates check constraint "loyalty_configs_never_alone"') then
    raise exception 'FAIL: loyalty r3: F a configuration could make reciprocity, concentration or volume hold alone';
  end if;
  -- False positive: a mutual-Clique pair, flagged reciprocal and concentrated, one of them also a highly active reader.
  perform pg_temp.join_clique('0025', '0026', -0.1);
  perform pg_temp.join_clique('0026', '0025', -0.1);
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail) values
    ('reciprocal_engagement', pg_temp.u('0025'), pg_temp.u('0026'), (now() - interval '1 day')::date, '{}'),
    ('pair_concentration', pg_temp.u('0025'), pg_temp.u('0026'), (now() - interval '1 day')::date, '{}'),
    ('reciprocal_engagement', pg_temp.u('0026'), pg_temp.u('0025'), (now() - interval '1 day')::date, '{}'),
    ('consumption_velocity', pg_temp.u('0025'), null, (now() - interval '1 day')::date, '{}');
  for i in 1..12 loop
    r := pg_temp.view('0025', pg_temp.post('0026', 29.0 + i * 0.01), 29.0 + i * 0.01 + 0.001);
    if r ->> 'status' <> 'issued' then
      raise exception 'FAIL: loyalty r3: F reciprocity plus volume held an award: %', r;
    end if;
  end loop;
  if (select integrity_class from sim.loyalty_awards where member_id = pg_temp.u('0025') order by id desc limit 1) <> 'legitimate_reciprocal'
     or (select integrity ->> 'rule' from sim.loyalty_awards where member_id = pg_temp.u('0025') order by id desc limit 1) <> 'relationship_signal_uncorroborated' then
    raise exception 'FAIL: loyalty r3: F the class or rule is wrong';
  end if;
  raise notice 'PASS: loyalty r3: F no configuration may make reciprocal engagement, pair concentration or consumption velocity a strong signal (the C2 check and this one), count velocity as corroboration, or split reciprocity and concentration into two families (constraint loyalty_configs_never_alone); a mutual-Clique pair flagged reciprocal and concentrated, one also a high-volume reader, earns 12 of 12 with no hold (legitimate reciprocal, relationship signal uncorroborated)';
end $$;

-- Nothing here wrote the legacy ledger; members cannot reach the controls.
do $$
begin
  if exists (select 1 from sim.points_ledger where member_id in (select pg_temp.u(lpad(g::text, 4, '0')) from generate_series(2, 30) g)) then
    raise exception 'FAIL: loyalty r3: the legacy ledger was written';
  end if;
  if pg_temp.call('0002', 'select to_jsonb(ops.set_loyalty_delegate(''founder'', ''x.y'', ''all'', 1, ''member''))') ->> 'error' is null
     or pg_temp.call('0002', 'select to_jsonb(sim.loyalty_expire_holds(null))') ->> 'error' is null
     or pg_temp.call('0002', 'select to_jsonb(ops.set_loyalty_candidate_in_force(''founder'', ''member'', ''PUT loyalty-eb2 IN FORCE''))') ->> 'error' is null then
    raise exception 'FAIL: loyalty r3: a member reached a control';
  end if;
  raise notice 'PASS: loyalty r3: the legacy ledger is untouched and members cannot reach the delegation, candidate or hold expiry controls';
end $$;

rollback;
\o
