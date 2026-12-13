-- TEST ONLY (throwaway databases). SP-UX-002 v1.3 — Engagement & Experience Update, S6 feedback recognition
-- (20270126400000). One transaction, rolled back. Proves:
--   * the point action feedback_recognition is 50 points, redeemable = false, in the rule version in force only, with
--     no label (not in the points schedule) and a daily limit (AC-7.2-2);
--   * with feedback_recognition off nothing can award, reverse or read recognition, even with ux13_feedback on;
--     nothing other than the award function writes the award record, and the points job reads it, never ops.feedback;
--   * an award needs the founder, a verified submission and a reason; it writes the approval record (who, when, why),
--     an audit event, the feedback history and one recognized, non-redeemable ledger entry (AC-7.2-1);
--   * redemption, the fan pool, settlement candidates, the member's accounting and every reward-eligible figure are
--     unchanged by an award: it shows only under Recognized (AC-7.2-2, AC-7.2-6);
--   * caps: 1 per member per calendar month in Toronto time, 3 per member during the pilot, a 4th refused; reversed
--     awards don't count (AC-7.2-3);
--   * duplicates: a linked submission is refused, and so is the earlier one once a duplicate of it was recognised
--     (AC-7.2-4);
--   * sample, synthetic, official, team (founder) and test (tester) accounts, suspended or restricted members and
--     members with a document outstanding are refused, and the ledger's own guards stay behind the award (AC-7.2-5);
--   * refused while rewards are paused and while the goal-based Connection qualification is live;
--   * the reversal goes through the normal path (a reversal entry), is audited, and puts the submission back to
--     verified (AC-7.2-7);
--   * members and visitors can't call the founder functions or read the records; a member reads only their own total;
--   * recognition takes no part in simulated rewards: an award and its reversal leave the member's Connection Score,
--     qualifying score and level unchanged (though the earlier score definition would have counted it), and a
--     recognition entry can't be put on hold, so the qualifying score's held deduction never includes it.
--
--   F 01 founder   A 02 member   B 03 member   C 04 member   S 05 sample creator   O 06 official account
--   T 07 tester    Y 08 synthetic   R 09 restricted member   P 10 member with a document outstanding   G 11 member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d18100' || n)::uuid $$;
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
-- A submission, as the member sends it (ux13_feedback must be on).
create sequence pg_temp.sent;
create function pg_temp.send(m text, body text) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, format('select to_jsonb(public.app_feedback_submit(''feature'', ''home'', %L, %L))', body, gen_random_uuid()));
  if r ? 'error' then raise exception 'FAIL: sending feedback: %', r; end if;
  -- Sent two days ago, in order, so the sending rate limits (kept, AC-7.1-2) don't get in the way of this test.
  update ops.feedback set created_at = now() - interval '2 days' + nextval('pg_temp.sent') * interval '1 second' where id = (r #>> '{}')::uuid;
  return (r #>> '{}')::uuid;
end $$;
-- The founder's calls.
create function pg_temp.verify(id uuid) returns jsonb language sql as $$
  select pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_set_status(%L, ''verified''))', id));
$$;
create function pg_temp.award(id uuid, reason text default 'Shipped in the December release.') returns jsonb language sql as $$
  select pg_temp.q('01', format('select public.app_founder_feedback_recognise(%L, %L)', id, reason));
$$;
create function pg_temp.reverse(id uuid, reason text default 'Awarded by mistake.') returns jsonb language sql as $$
  select pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_recognition_reverse(%L, %L))', id, reason));
$$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- Everything that is or could become reward-eligible, for one member, and the shared pool figures.
create function pg_temp.economics(m text) returns jsonb language sql as $$
  select pg_catalog.jsonb_build_object(
    'mine', pg_temp.q(m, 'select to_jsonb(x) - ''recognized'' from public.app_my_points() x'),
    'outstanding', (select coalesce(jsonb_agg(to_jsonb(o) order by o.member_id), '[]') from sim.outstanding() o),
    'pool', sim.open_pool_cents(),
    'candidates', (select coalesce(jsonb_agg(to_jsonb(c) order by c.ledger, c.entry_id), '[]') from sim.settlement_candidates(now() + interval '1 day', null) c),
    'accounting', sim.member_accounting(pg_temp.u(m)),
    'in_pool', (select count(*) from sim.points_ledger l where sim.in_pool(l.id)),
    'redeemable', (select coalesce(sum(l.points), 0) from sim.points_ledger l where l.member_id = pg_temp.u(m) and l.redeemable),
    'qualifications', (select count(*) from sim.qualifications));
$$;
-- The Connection Score, the qualifying score and the level: recognition takes no part in them.
create function pg_temp.scores(m text) returns jsonb language sql as $$
  select pg_catalog.jsonb_build_object('score', sim.connection_score(pg_temp.u(m)), 'qualifying', sim.qualifying_score(pg_temp.u(m)),
                                       'level', sim.connection_level(sim.connection_score(pg_temp.u(m))));
$$;
-- 20270117000000's score, without the exclusion: what recognition would have added.
create function pg_temp.old_score(m text) returns bigint language sql as $$
  select coalesce(sum(l.points), 0)::bigint + sim.loyalty_confirmed_points(pg_temp.u(m)) from sim.points_ledger l
  where l.member_id = pg_temp.u(m) and l.reverses is null and l.points > 0
    and (not l.redeemable or l.economy)
    and sim.award_state(l.id) in ('recognized', 'approved', 'settled');
$$;
create function pg_temp.member_economics(m text) returns jsonb language sql as $$
  select pg_temp.economics(m);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'ux13-s6-' || n || '@example.test', now() - interval '10 days', '{}'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n;
reset role;
update public.profiles set username = 'ux13s6_' || right(id::text, 2), display_name = 'Ux13 S6 ' || right(id::text, 2)
where id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('ux13-s6-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'ux13-s6-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ux13-s6-test') from unnest(array['02', '03', '04', '05', '06', '08', '09', '10', '11']) n;
select ops.grant_member_access(pg_temp.u('07'), 'tester', 'ux13-s6-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n
on conflict do nothing;
select ops.set_policy_requirements('ux13-s6-test', null, null, null, null, 'ux13 s6 test: none required');

-- A pool and reward-eligible points that already exist (B's approved referral, simulated content revenue).
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
values (pg_temp.u('03'), 'qualified_referral', 100, true, 'approved', 'gam2-v1', 'ux13-s6-test:approved-referral');
insert into sim.revenue_entries (month, kind, creator_id, net_cents, note, recorded_by)
values (date_trunc('month', now())::date, 'content_ad', pg_temp.u('04'), 10000, 'ux13 s6 test revenue', 'test');

-- ===========================================================================
-- 1. The point action, and the switch off
do $$
declare
  v_version text := (select rule_version from sim.reward_settings where id);
  a1 uuid;
  r jsonb;
begin
  perform pg_temp.ok((select count(*) from sim.point_rules where action = 'feedback_recognition') = 1, 'one feedback_recognition rule');
  perform pg_temp.ok(exists (select 1 from sim.point_rules where action = 'feedback_recognition' and version = v_version and points = 50
                                and not redeemable and daily_cap = 1 and clique_points is null and label is null and display_order is null),
                     'feedback_recognition: 50 points, not redeemable, in the version in force, not in the points schedule');
  perform pg_temp.ok((select points from sim.point_rules where version = v_version and action = 'qualified_referral') = 100
                     and (select redeemable from sim.point_rules where version = v_version and action = 'qualified_referral'),
                     'the redeemable referral rule is as it was');
  perform pg_temp.ok(not (pg_temp.q('02', 'select public.app_boost_overview()')::text ~ 'feedback_recognition'), 'Boost does not list recognition as an earning action');
  perform pg_temp.ok((select monthly_cap = 1 and pilot_cap = 3 and time_zone = 'America/Toronto' from sim.recognition_settings), 'the caps are 1 a month and 3 in the pilot, Toronto time');
  perform pg_temp.ok(not ops.feature_on('feedback_recognition') and not ops.feature_on('ux13_feedback'), 'both switches start off');

  -- Off: nothing can award, even with a verified submission and ux13_feedback on.
  perform pg_temp.switch('ux13_feedback', true);
  a1 := pg_temp.send('02', 'Let me reorder my Clique so favourites come first.');
  perform pg_temp.ok(not (pg_temp.verify(a1) ? 'error'), 'the founder verifies the submission');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(a1)) = 'not_available', 'with feedback_recognition off the founder cannot award');
  perform pg_temp.ok(pg_temp.err(pg_temp.reverse(a1)) = 'not_available', 'nor reverse');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_my_feedback_recognition()')) = 'not_available', 'nor can a member read recognition');
  begin
    perform sim.feedback_recognition_award(pg_temp.u('02'), a1, '{}', pg_temp.u('01'), 'Called directly while off.');
    raise exception 'FAIL: the server award worked while off';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'not_available', 'the server award refuses while off: ' || sqlerrm);
  end;
  perform pg_temp.ok(not exists (select 1 from sim.recognition_awards) and not exists (select 1 from sim.recognition_events)
                     and not exists (select 1 from sim.points_ledger where action = 'feedback_recognition'), 'nothing was recorded while off');
  perform pg_temp.ok((select status from ops.feedback where id = a1) = 'verified', 'the submission is still verified');

  -- Only the award function writes the record; only the points job writes the ledger entry; neither reads feedback.
  perform pg_temp.ok((select array_agg(p.oid::regprocedure::text order by 1) from pg_proc p
                      where p.prosrc ~* 'insert\s+into\s+sim\.recognition_awards') = array['sim.feedback_recognition_award(uuid,uuid,uuid[],uuid,text)'],
                     'only sim.feedback_recognition_award writes the award record');
  perform pg_temp.ok((select array_agg(p.oid::regprocedure::text order by 1) from pg_proc p
                      where p.prosrc ~ '''feedback_recognition'', v_award\.amount') = array['sim.feedback_recognition_issue(bigint)'],
                     'only the points job writes a feedback_recognition entry');
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where n.nspname = 'sim' and p.proname like 'feedback\_recognition\_%' and p.prosrc ~ '\mops\.feedback'),
                     'no recognition server function reads ops.feedback');
  perform pg_temp.ok(position('sim.recognition_awards' in (select prosrc from pg_proc where oid = 'sim.feedback_recognition_issue(bigint)'::regprocedure)) > 0,
                     'the points job reads the award record');
  raise notice 'PASS: ux13 s6: feedback_recognition is 50 points, not redeemable, in the version in force only and not in any schedule; with the switch off nothing can award, reverse or read recognition; only the award function writes the record and only the points job, which never reads feedback, writes the ledger entry';
end $$;

-- ===========================================================================
-- 2. An award: the approval record, the audit, the ledger, and nothing reward-eligible changes
do $$
declare
  a1 uuid := (select id from ops.feedback where submitter_id = pg_temp.u('02'));
  before_a jsonb;
  before_b jsonb;
  pts_before jsonb;
  pts_after jsonb;
  sc_before jsonb;
  old_before bigint;
  r jsonb;
  w sim.recognition_awards%rowtype;
  l sim.points_ledger%rowtype;
begin
  perform pg_temp.switch('feedback_recognition', true);
  before_a := pg_temp.member_economics('02');
  before_b := pg_temp.member_economics('03');
  perform pg_temp.ok(not (before_a ? 'error') and (before_b -> 'outstanding') <> '[]'::jsonb and (before_b ->> 'pool')::bigint > 0,
                     'the pool and the reward-eligible points exist before: ' || before_b::text);
  pts_before := pg_temp.q('02', 'select to_jsonb(x) from public.app_my_points() x');
  sc_before := pg_temp.scores('02');
  old_before := pg_temp.old_score('02');

  -- Refusals first: a member, a visitor, no reason, an unverified submission.
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', format('select public.app_founder_feedback_recognise(%L, ''I want it.'')', a1))) = 'not_founder', 'a member cannot award');
  perform pg_temp.ok(pg_temp.q(null, format('select public.app_founder_feedback_recognise(%L, ''I want it.'')', a1)) ? 'error', 'a visitor cannot award');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(a1, ' ')) = 'reason_required', 'a reason is required');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(gen_random_uuid())) = 'not_found', 'an unknown submission is not found');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(pg_temp.send('02', 'An idea the founder has not verified yet.'))) = 'not_verified', 'only a verified submission');

  r := pg_temp.award(a1);
  perform pg_temp.ok(not (r ? 'error') and r ->> 'status' = 'recognised', 'the founder recognises a verified submission: ' || r::text);
  select * into w from sim.recognition_awards where feedback_id = a1;
  perform pg_temp.ok(w.member_id = pg_temp.u('02') and w.amount = 50 and w.approved_by = pg_temp.u('01') and w.approved_at is not null
                     and w.reason = 'Shipped in the December release.' and w.id = (r ->> 'award')::bigint,
                     'the approval record: member, feedback, amount, who, when and why');
  perform pg_temp.ok((select count(*) from sim.recognition_events e where e.award_id = w.id and e.event = 'awarded' and e.actor_id = pg_temp.u('01')
                        and e.reason = w.reason and e.db_session_user is not null) = 1, 'the award is audited');
  perform pg_temp.ok((select count(*) from ops.feedback_actions x where x.feedback_id = a1 and x.to_status = 'recognised' and x.from_status = 'verified'
                        and x.actor_id = pg_temp.u('01') and x.detail = 'Recognition award ' || w.id) = 1, 'the feedback history records it');
  perform pg_temp.ok((select status from ops.feedback where id = a1) = 'recognised', 'the submission is recognised');
  select * into l from sim.points_ledger where source_key = 'feedback-recognition:' || w.id;
  perform pg_temp.ok(l.member_id = pg_temp.u('02') and l.action = 'feedback_recognition' and l.points = 50 and not l.redeemable
                     and l.status = 'recognized' and l.rule_version = (select rule_version from sim.reward_settings where id)
                     and not l.economy and not l.clique and l.creator_id is null and l.post_id is null and l.reverses is null,
                     'one recognized, non-redeemable ledger entry under the version in force');
  perform pg_temp.ok(sim.feedback_recognition_issue(w.id) = l.id and (select count(*) from sim.points_ledger where action = 'feedback_recognition') = 1,
                     'the points job is idempotent');

  -- Recognized only.
  pts_after := pg_temp.q('02', 'select to_jsonb(x) from public.app_my_points() x');
  perform pg_temp.ok((pts_after ->> 'recognized')::bigint = (pts_before ->> 'recognized')::bigint + 50, 'Recognized goes up by 50');
  perform pg_temp.ok(pts_after - 'recognized' = pts_before - 'recognized', 'every other figure of my points is unchanged: ' || pts_after::text);
  perform pg_temp.ok(pg_temp.member_economics('02') = before_a, 'redemption, the fan pool, settlement candidates, accounting and qualifications are unchanged for the member');
  perform pg_temp.ok(pg_temp.member_economics('03') = before_b, 'and for everyone else');
  perform pg_temp.ok(pg_temp.scores('02') = sc_before, 'the Connection Score, qualifying score and level are unchanged by the award: ' || pg_temp.scores('02')::text);
  perform pg_temp.ok(pg_temp.old_score('02') = old_before + 50, 'which the earlier score definition would have counted (the exclusion is what keeps it out)');
  perform pg_temp.ok(position('l.action <> ''feedback_recognition''' in (select prosrc from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure)) > 0
                     and position('sim.connection_score(p_member)' in (select prosrc from pg_proc where oid = 'sim.qualifying_score(uuid)'::regprocedure)) > 0,
                     'the score leaves recognition out, and the qualifying score follows it');
  -- A recognition entry can't be held, so the qualifying score's held deduction can never include it.
  perform pg_temp.ok(pg_temp.q('01', format('select to_jsonb(public.app_founder_hold_award(%s, ''Hold it.''))', l.id)) ->> 'error' = 'not_found',
                     'the founder cannot hold a recognition entry (holds are for economy entries only)');
  perform pg_temp.ok(not exists (select 1 from sim.award_holds h join sim.points_ledger x on x.id = h.award_id where x.action = 'feedback_recognition')
                     and not sim.award_held(l.id) and sim.qualifying_score(pg_temp.u('02')) >= 0
                     and sim.qualifying_score(pg_temp.u('02')) = sim.connection_score(pg_temp.u('02')),
                     'no recognition entry is held; the qualifying score is the score and never negative');
  perform pg_temp.ok(not sim.in_pool(l.id) and not exists (select 1 from sim.outstanding() o where o.member_id = pg_temp.u('02'))
                     and not exists (select 1 from sim.settlement_candidates(now() + interval '1 day', pg_temp.u('02'))),
                     'the entry is never in the pool, outstanding or a settlement candidate');
  r := pg_temp.q('02', 'select jsonb_agg(jsonb_build_array(action, points, redeemable, status)) from public.app_my_points_history() where action = ''feedback_recognition''');
  perform pg_temp.ok(r = '[["feedback_recognition", 50, false, "recognized"]]'::jsonb, 'the member''s history shows it as recognition: ' || r::text);
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_my_feedback_recognition()') = '{"points": 50, "awards": 1}'::jsonb, 'the member reads their own recognition');
  perform pg_temp.ok(pg_temp.q('03', 'select public.app_my_feedback_recognition()') = '{"points": 0, "awards": 0}'::jsonb, 'another member reads only their own');
  perform pg_temp.ok(pg_temp.q('03', format('select to_jsonb(status) from public.app_my_feedback() where id = %L', a1)) = 'null'::jsonb, 'nor sees another''s feedback');
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(status) from public.app_my_feedback() where id = %L', a1)) = '"recognised"'::jsonb, 'the member sees it recognised');
  raise notice 'PASS: ux13 s6: the founder''s award writes the approval record (who, when, why), is audited and issues one recognized, non-redeemable ledger entry; only Recognized changes: redemption, the fan pool, settlement candidates, accounting, qualifications, every reward-eligible figure, the Connection Score, qualifying score and level are unchanged; recognition entries cannot be held';
end $$;

-- ===========================================================================
-- 3. Caps: 1 a calendar month (Toronto), 3 in the pilot, reversed awards don't count
do $$
declare
  a2 uuid;
  a3 uuid;
  a4 uuid;
  a5 uuid;
  sc jsonb;
  econ jsonb;
  v_start timestamptz := date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto';
begin
  a2 := pg_temp.send('02', 'A second idea from the same member.');
  a3 := pg_temp.send('02', 'A third idea from the same member.');
  a4 := pg_temp.send('02', 'A fourth idea from the same member.');
  a5 := pg_temp.send('02', 'A fifth idea from the same member.');
  perform pg_temp.verify(x) from unnest(array[a2, a3, a4, a5]) x;
  sc := pg_temp.scores('02');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(a2)) = 'monthly_limit', 'a second award in the same month is refused');
  perform pg_temp.ok((select count(*) from sim.recognition_awards) = 1 and (select status from ops.feedback where id = a2) = 'verified', 'a refusal records nothing');

  alter table sim.recognition_awards disable trigger recognition_awards_append_only;
  -- One minute into this month in Toronto: still this month.
  update sim.recognition_awards set approved_at = v_start + interval '1 minute';
  perform pg_temp.ok(pg_temp.err(pg_temp.award(a2)) = 'monthly_limit', 'an award just after midnight in Toronto on the 1st counts in this month');
  -- One minute before it (already this month in UTC when Toronto is behind): last month.
  update sim.recognition_awards set approved_at = v_start - interval '1 minute';
  alter table sim.recognition_awards enable trigger recognition_awards_append_only;
  perform pg_temp.ok(v_start - interval '1 minute' > date_trunc('month', v_start), 'the minute before the Toronto month starts is in the same UTC month');
  perform pg_temp.ok(not (pg_temp.award(a2) ? 'error'), 'an award in an earlier Toronto month does not count this month');

  alter table sim.recognition_awards disable trigger recognition_awards_append_only;
  update sim.recognition_awards set approved_at = approved_at - interval '40 days' where feedback_id = a2;
  alter table sim.recognition_awards enable trigger recognition_awards_append_only;
  perform pg_temp.ok(not (pg_temp.award(a3) ? 'error'), 'a third award in a new month');
  alter table sim.recognition_awards disable trigger recognition_awards_append_only;
  update sim.recognition_awards set approved_at = approved_at - interval '80 days' where feedback_id = a3;
  alter table sim.recognition_awards enable trigger recognition_awards_append_only;
  perform pg_temp.ok(pg_temp.scores('02') = sc, 'three awards later, the Connection Score, qualifying score and level are unchanged');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(a4)) = 'pilot_limit', 'a 4th award during the pilot is refused, even in a new month');
  perform pg_temp.ok((select count(*) from sim.recognition_awards where member_id = pg_temp.u('02')) = 3
                     and (select sum(points) from sim.points_ledger where member_id = pg_temp.u('02') and action = 'feedback_recognition') = 150,
                     'three awards, 150 recognition points');

  -- A reversed award no longer counts toward the caps. The reversal leaves the scores unchanged too.
  sc := pg_temp.scores('02');
  econ := pg_temp.member_economics('02');
  perform pg_temp.ok(not (pg_temp.reverse(a3) ? 'error'), 'the founder reverses an award');
  perform pg_temp.ok(pg_temp.scores('02') = sc, 'the Connection Score, qualifying score and level are unchanged by the reversal: ' || sc::text);
  perform pg_temp.ok(pg_temp.member_economics('02') = econ, 'and so is everything reward-eligible');
  perform pg_temp.ok(not (pg_temp.award(a4) ? 'error'), 'after a reversal the member can be recognised again');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(a5)) = 'monthly_limit', 'still once a month');
  raise notice 'PASS: ux13 s6: at most 1 award per member per calendar month in Toronto time and 3 during the pilot (a 4th refused); refusals record nothing; reversed awards do not count; neither the awards nor a reversal change the Connection Score, qualifying score or level';
end $$;

-- ===========================================================================
-- 4. Reversal through the normal path
do $$
declare
  a3 uuid := (select id from ops.feedback where body = 'A third idea from the same member.');
  w bigint := (select id from sim.recognition_awards where feedback_id = (select id from ops.feedback where body = 'A third idea from the same member.'));
  pts jsonb;
begin
  perform pg_temp.ok(exists (select 1 from sim.points_ledger l where l.source_key = 'feedback-recognition-reversed:' || w and l.status = 'reversal' and l.points = -50
                               and not l.redeemable and l.reverses = (select id from sim.points_ledger where source_key = 'feedback-recognition:' || w)),
                     'the reversal is a reversal entry through sim.reverse; the award entry is kept');
  perform pg_temp.ok(sim.award_state((select id from sim.points_ledger where source_key = 'feedback-recognition:' || w)) = 'reversal', 'the award reads as reversed');
  perform pg_temp.ok((select count(*) from sim.recognition_events where award_id = w and event = 'reversed' and actor_id = pg_temp.u('01') and reason = 'Awarded by mistake.') = 1,
                     'the reversal is audited');
  perform pg_temp.ok(exists (select 1 from sim.recognition_awards where id = w), 'the approval record is kept');
  perform pg_temp.ok((select status from ops.feedback where id = a3) = 'verified'
                     and exists (select 1 from ops.feedback_actions where feedback_id = a3 and from_status = 'recognised' and to_status = 'verified'),
                     'the submission is back to verified, recorded');
  perform pg_temp.ok(pg_temp.err(pg_temp.reverse(a3)) = 'already_reversed', 'a reversal happens once');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(a3)) = 'already_recognised', 'a reversed submission is not awarded again');
  perform pg_temp.ok(pg_temp.err(pg_temp.reverse(pg_temp.send('03', 'Never recognised at all, this one.'))) = 'not_found', 'nothing to reverse without an award');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select to_jsonb(public.app_founder_feedback_recognition_reverse(%L, ''Mine.''))', a3))) = 'not_founder', 'a member cannot reverse');
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_my_feedback_recognition()') = '{"points": 150, "awards": 3}'::jsonb, 'the member''s total is net of the reversal');
  pts := pg_temp.q('02', 'select to_jsonb(x) from public.app_my_points() x');
  perform pg_temp.ok((pts ->> 'redeemable_approved')::bigint = 0 and (pts ->> 'redeemable_pending')::bigint = 0 and (pts ->> 'simulated_value_cents')::bigint = 0,
                     'still nothing reward-eligible: ' || pts::text);
  raise notice 'PASS: ux13 s6: a reversal goes through the normal path (a reversal entry, the award kept), once, audited, the submission back to verified and never awarded again';
end $$;

-- ===========================================================================
-- 5. Duplicates: the first verified submission only
do $$
declare
  b1 uuid;
  b2 uuid;
  c1 uuid;
  c2 uuid;
begin
  b1 := pg_temp.send('03', 'Dark mode for late-night reading, please.');
  update ops.feedback set created_at = now() - interval '3 days' where id = b1;
  b2 := pg_temp.send('04', 'Please add a dark mode to the app.');
  perform pg_temp.ok(not (pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_link(%L, %L))', b2, b1)) ? 'error'), 'the later one is linked');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(b2)) = 'duplicate', 'a linked duplicate is refused');
  perform pg_temp.verify(b1);
  perform pg_temp.ok(not (pg_temp.award(b1) ? 'error'), 'the first verified submission is recognised');
  perform pg_temp.ok(pg_temp.q('04', 'select public.app_my_feedback_recognition()') = '{"points": 0, "awards": 0}'::jsonb, 'the duplicate''s author gets nothing');

  -- The later one recognised first, then found to duplicate an earlier one: the earlier one is refused.
  c1 := pg_temp.send('03', 'Show the time a post was edited.');
  update ops.feedback set created_at = now() - interval '3 days' where id = c1;
  c2 := pg_temp.send('04', 'Tell me when a post was edited, and when.');
  perform pg_temp.verify(c2);
  perform pg_temp.ok(not (pg_temp.award(c2) ? 'error'), 'the later submission was recognised first');
  perform pg_temp.ok(not (pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_link(%L, %L))', c2, c1)) ? 'error'), 'then linked to the earlier one');
  perform pg_temp.verify(c1);
  perform pg_temp.ok(pg_temp.err(pg_temp.award(c1)) = 'already_recognised', 'the same idea is not recognised twice');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(c2)) = 'duplicate', 'and the linked one is not recognised again');
  raise notice 'PASS: ux13 s6: duplicates: a linked submission is refused and the idea is recognised once, for the first verified submission';
end $$;

-- ===========================================================================
-- 6. Accounts that can't receive awards, and the economic guards
do $$
declare
  v uuid;
  w bigint;
  r jsonb;
begin
  insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by) values (pg_temp.u('05'), 'sample_creator', 'int.food', 'Sample', 'test');
  delete from social.official_account;
  insert into social.official_account (user_id, set_up_by) values (pg_temp.u('06'), 'test');
  insert into ops.synthetic_accounts (user_id, run_label) values (pg_temp.u('08'), 'ux13-s6-test');
  insert into ops.enforcements (member_id, level, reason, ends_at) values (pg_temp.u('09'), 'restriction', 'spam', now() + interval '7 days');
  -- Direct rows: some of these accounts can't send feedback any more.
  insert into ops.feedback (submitter_id, category, feature, body, client_request_id, status)
  select pg_temp.u(n), 'feature', 'home', 'A verified idea from account ' || n || '.', gen_random_uuid(), 'verified'
  from unnest(array['01', '05', '06', '07', '08', '09', '10']) n;
  for v in select f.id from ops.feedback f where f.submitter_id in (select pg_temp.u(n) from unnest(array['01', '05', '06', '07', '08', '09']) n) and f.status = 'verified' loop
    perform pg_temp.ok(pg_temp.err(pg_temp.award(v)) = 'not_eligible', 'refused: ' || (select body from ops.feedback where id = v) || ' ' || pg_temp.award(v)::text);
  end loop;
  -- A member with a required document outstanding (10).
  perform ops.set_policy_requirements('ux13-s6-test', '1.0-interim', '1.0-interim', '1.0-interim', '1.5-interim', 'ux13 s6 test: documents required');
  -- The founder accepts them; member 10 doesn't.
  r := pg_temp.q('01', $q$select public.app_accept_current_policies('s6-test-v1', '{"terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.5-interim"}')$q$);
  perform pg_temp.ok(not (r ? 'error') and not ops.policies_outstanding(pg_temp.u('01')), 'the founder accepted: ' || r::text);
  perform pg_temp.ok(ops.policies_outstanding(pg_temp.u('10')), 'member 10 has a document outstanding');
  v := (select id from ops.feedback where submitter_id = pg_temp.u('10'));
  perform pg_temp.ok(pg_temp.err(pg_temp.award(v)) = 'not_eligible', 'refused with a document outstanding: ' || pg_temp.award(v)::text);
  perform ops.set_policy_requirements('ux13-s6-test', null, null, null, null, 'ux13 s6 test: none required');
  perform pg_temp.ok(not exists (select 1 from sim.recognition_awards a where a.member_id in (select pg_temp.u(n) from unnest(array['01', '05', '06', '07', '08', '09', '10']) n)),
                     'none of them has an award');

  -- Behind the founder function, the ledger's own sample and official guards still hold: an award record for such an
  -- account can never get points (the points job refuses rather than leave a record without its entry).
  insert into sim.recognition_awards (member_id, feedback_id, amount, approved_by, reason)
  values (pg_temp.u('05'), (select id from ops.feedback where submitter_id = pg_temp.u('05') and status = 'verified'), 50, pg_temp.u('01'), 'Direct test row.')
  returning id into w;
  begin
    perform sim.feedback_recognition_issue(w);
    raise exception 'FAIL: points were issued to a sample creator';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'not_eligible', 'the ledger guards refuse a sample creator: ' || sqlerrm);
  end;
  perform pg_temp.ok(not exists (select 1 from sim.points_ledger where member_id = pg_temp.u('05') and action = 'feedback_recognition'), 'no entry for the sample creator');

  -- Paused rewards, and the live goal-based qualification, refuse.
  v := pg_temp.send('11', 'An idea for when rewards are paused.');
  perform pg_temp.verify(v);
  update sim.reward_settings set paused = true where id;
  perform pg_temp.ok(pg_temp.err(pg_temp.award(v)) = 'rewards_paused', 'refused while rewards are paused');
  update sim.reward_settings set paused = false where id;
  perform ops.set_economy_setting('test', 'unified_economy', true, 'ux13 s6 test');
  perform pg_temp.ok(not sim.legacy_content_retired(), 'the legacy handover is not recorded here');
  perform pg_temp.ok(pg_temp.err(pg_temp.award(v)) = 'not_available', 'refused while the Connection qualification is live');
  perform ops.set_economy_setting('test', 'unified_economy', false, 'ux13 s6 test');
  perform pg_temp.ok(not (pg_temp.award(v) ? 'error'), 'and awarded once it is not');
  raise notice 'PASS: ux13 s6: sample, synthetic, official, team and test accounts, restricted members and members with a document outstanding are refused, the ledger''s own guards stay behind the award, and nothing is awarded while rewards are paused or the Connection qualification is live';
end $$;

-- ===========================================================================
-- 7. Privacy, and the switch off again
do $$
begin
  perform pg_temp.ok(pg_temp.q('02', 'select to_jsonb(count(*)) from sim.recognition_awards') ? 'error', 'a member cannot read the award record');
  perform pg_temp.ok(pg_temp.q('01', 'select to_jsonb(count(*)) from sim.recognition_events') ? 'error', 'nor can the founder read the audit record directly');
  perform pg_temp.ok(pg_temp.q('02', 'select to_jsonb(count(*)) from sim.recognition_settings') ? 'error', 'nor the settings');
  perform pg_temp.ok(pg_temp.q(null, 'select public.app_my_feedback_recognition()') ? 'error', 'a visitor reads nothing');
  perform pg_temp.ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('sim.recognition_settings'::regclass, 'sim.recognition_events'::regclass))
                     and not has_table_privilege('authenticated', 'sim.recognition_events', 'select,insert,update,delete')
                     and not has_table_privilege('authenticated', 'sim.recognition_settings', 'select,insert,update,delete')
                     and not has_table_privilege('anon', 'sim.recognition_events', 'select'), 'row-level security on, no grant');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'sim.feedback_recognition_award(uuid, uuid, uuid[], uuid, text)', 'execute')
                     and not has_function_privilege('authenticated', 'sim.feedback_recognition_issue(bigint)', 'execute')
                     and not has_function_privilege('authenticated', 'sim.feedback_recognition_reverse(uuid, uuid, text)', 'execute')
                     and not has_function_privilege('authenticated', 'sim.feedback_recognition_points(uuid)', 'execute')
                     and not has_function_privilege('anon', 'public.app_founder_feedback_recognise(uuid, text)', 'execute'), 'the server functions are server only');
  begin
    update sim.recognition_events set reason = 'changed' where true;
    raise exception 'FAIL: the audit record was edited';
  exception when others then
    perform pg_temp.ok(sqlerrm !~ 'FAIL', 'the audit record is append-only: ' || sqlerrm);
  end;

  perform pg_temp.switch('feedback_recognition', false);
  perform pg_temp.ok(pg_temp.err(pg_temp.award((select id from ops.feedback where body = 'A fifth idea from the same member.'))) = 'not_available', 'off again: no award');
  perform pg_temp.ok(pg_temp.err(pg_temp.reverse((select id from ops.feedback where body = 'Dark mode for late-night reading, please.'))) = 'not_available', 'no reversal');
  perform pg_temp.ok((pg_temp.q('02', 'select to_jsonb(x) from public.app_my_points() x') ->> 'recognized')::bigint >= 150, 'points already issued stay under Recognized');
  raise notice 'PASS: ux13 s6: the records are closed to members and visitors, the audit is append-only, the server functions are server only; switched off again, nothing awards or reverses and issued points stay under Recognized';
end $$;

-- ===========================================================================
-- 8. Check 082 (the legacy handover) with recognition awarded after the handover, as on Staging (run #98, Dec 12,
--    2026): recognition entries are not legacy content awards, and a legacy content award or a recognition entry in
--    any other shape still fails the check. Everything here is rolled back with the rest of this file.
do $$
begin
  perform sim.retire_legacy_content('test', 'ux13 s6: the handover recorded with recognition already awarded');
  perform pg_temp.ok((select count(*) from sim.points_ledger l, sim.legacy_handover h
                      where l.action = 'feedback_recognition' and l.reverses is null and l.created_at >= h.retired_at) > 0,
                     'recognition entries exist after the handover');
end $$;
\o
\i supabase/tests/082_loyalty_legacy_handover.sql
\o /dev/null
savepoint legacy_after_handover;
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
select pg_temp.u('02'), 'save', 1, false, 'recognized', r.rule_version, 'save:810-legacy-after-handover' from sim.reward_settings r where r.id;
\set ON_ERROR_STOP off
\i supabase/tests/082_loyalty_legacy_handover.sql
\set ON_ERROR_STOP on
rollback to savepoint legacy_after_handover;
select pg_temp.ok(:'LAST_ERROR_MESSAGE' like '%a legacy content award or refusal was recorded after the handover%',
                  'check 082 still fails on a legacy content award after the handover: ' || :'LAST_ERROR_MESSAGE');
\set LAST_ERROR_MESSAGE ''
savepoint forged_recognition;
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
select pg_temp.u('02'), 'feedback_recognition', 50, true, 'recognized', r.rule_version, 'feedback-recognition:999999' from sim.reward_settings r where r.id;
\set ON_ERROR_STOP off
\i supabase/tests/082_loyalty_legacy_handover.sql
\set ON_ERROR_STOP on
rollback to savepoint forged_recognition;
select pg_temp.ok(:'LAST_ERROR_MESSAGE' like '%a legacy content award or refusal was recorded after the handover%',
                  'check 082 still fails on a recognition entry in any other shape (here redeemable): ' || :'LAST_ERROR_MESSAGE');
\o
do $$ begin raise notice 'PASS: ux13 s6: check 082 passes with recognition awarded after the legacy handover, and still fails on a legacy content award or a recognition entry in any other shape'; end $$;
\o /dev/null

rollback;
