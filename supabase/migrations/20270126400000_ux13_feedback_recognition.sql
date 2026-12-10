-- SP-UX-002 v1.3 — Engagement & Experience Update, stream S6 (feedback recognition).
-- docs/sp-ux-002/v1.3/04-TECHNICAL-IMPACT.md §8; 06-FINAL-APPROVAL-PACK.md §4 (Rewards Rules 1.5-interim, section 1A);
-- 07-TRACEABILITY.md AC-7.2-1 to 7.
--
-- ECONOMIC, and invisible: everything here acts only while the switch feedback_recognition is on, and it is created
-- off by 20270126000000. It stays off until the founder separately authorizes Rewards Rules 1.5-interim and that
-- version is accepted. Nothing existing is rewritten: no existing point rule row, no redeemable value, no reward
-- calculation changes, and no existing function changes except sim.connection_score (item 7), which only leaves
-- the new action out.
--
--   1. The point action feedback_recognition: 50 points, redeemable = false, in the point rule version in force
--      (sim.reward_settings.rule_version, the version sim.award reads). daily_cap 1 (every earning action has one);
--      the real limits are the monthly and pilot caps below. No label, so it is not listed in the points schedule or
--      in Boost: sending feedback never earns anything by itself.
--   2. Caps in settings (sim.recognition_settings): at most 1 award per member per calendar month (America/Toronto)
--      and 3 per member during the pilot. Reversed awards do not count toward either cap.
--   3. The award, founder only (public.app_founder_feedback_recognise): for a verified submission that is not linked
--      as a duplicate, and only when no submission linked to it was recognised. The approval record
--      (sim.recognition_awards: member, feedback, amount, approved_by, approved_at, reason) is written first; the
--      points job (sim.feedback_recognition_issue) then reads only that record and the rule in force, never
--      ops.feedback, and writes one non-redeemable, recognized entry to sim.points_ledger (source key
--      feedback-recognition:<award id>), exactly the kind of entry the existing machinery uses for recognized
--      points. It does not go through sim.award: that function makes every action redeemable under the unified
--      economy and stops non-referral actions after the legacy handover.
--      Refused: sample, synthetic (ops.is_managed), official (social.is_official), team and test accounts (founder
--      and tester cohorts; checked by the founder function, the ledger's sample and official guards behind it),
--      members without active access or a confirmed email, suspended or restricted members, members with a required
--      document outstanding; while rewards are paused; while the goal-based Connection
--      qualification is live (unified economy on before the legacy handover), so recognition can never help anyone
--      qualify for simulated earnings.
--   4. Every award and reversal is recorded (sim.recognition_events: award, event, actor, reason, time, database
--      session), and the feedback's own history records the status change.
--   5. Reversal through the normal path (sim.reverse, a reversal entry in the ledger; AC-7.2-7), founder only.
--   6. The member's own recognition total (public.app_my_feedback_recognition), for the note under Recognized in
--      My Split.
--
-- Because the entry is redeemable = false and economy = false, the redemption, fan pool and settlement calculations
-- (sim.outstanding, sim.in_pool, sim.settlement_candidates, sim.member_accounting) skip it by the rule they already
-- apply; it shows only under Recognized (public.app_my_points.recognized).
--   7. Recognition points don't take part in simulated rewards (06-FINAL-APPROVAL-PACK.md: "Recognition points can't
--      be redeemed and don't take part in simulated rewards"): sim.connection_score, and so sim.qualifying_score, the
--      level and Connection qualification, leave feedback_recognition out. The definition is 20270117000000's word
--      for word plus that one condition. qualifying_score's held-points deduction cannot include recognition: holds
--      are placed only on economy entries (app_founder_hold_award), and these are economy = false.

-- ---------------------------------------------------------------------------
-- 1. The point action

do $$
declare
  v_list text[];
  v_version text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'sim.point_rules'::regclass and c.conname = 'point_rules_action_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('qualified_referral' = any (v_list)) then
    raise exception 'the point action list could not be read';
  end if;
  if not ('feedback_recognition' = any (v_list)) then
    v_list := v_list || 'feedback_recognition'::text;
  end if;
  alter table sim.point_rules drop constraint point_rules_action_check;
  execute pg_catalog.format('alter table sim.point_rules add constraint point_rules_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
  select s.rule_version into v_version from sim.reward_settings s where s.id;
  if v_version is null or not exists (select 1 from sim.point_rules r where r.version = v_version) then
    raise exception 'the point rule version in force could not be read';
  end if;
  insert into sim.point_rules (version, action, points, redeemable, daily_cap, clique_points, label, display_order)
  values (v_version, 'feedback_recognition', 50, false, 1, null, null, null);
end $$;

-- Recognition stays out of the Connection Score (item 7). 20270117000000's definition plus the last condition;
-- create or replace keeps its owner and grants (revoked from public, anon, authenticated).
create or replace function sim.connection_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.points), 0)::bigint + sim.loyalty_confirmed_points(p_member) from sim.points_ledger l
  where l.member_id = p_member and l.reverses is null and l.points > 0
    and (not l.redeemable or l.economy)
    and sim.award_state(l.id) in ('recognized', 'approved', 'settled')
    and l.action <> 'feedback_recognition';
$$;

-- ---------------------------------------------------------------------------
-- 2. Settings and the audit record

create table sim.recognition_settings (
  id           boolean primary key default true check (id),
  monthly_cap  integer not null default 1 check (monthly_cap between 0 and 10),
  pilot_cap    integer not null default 3 check (pilot_cap between 0 and 50),
  time_zone    text not null default 'America/Toronto' check (time_zone = 'America/Toronto'),
  updated_at   timestamptz not null default pg_catalog.now(),
  updated_by   text not null default 'migration:20270126400000' check (char_length(updated_by) between 1 and 100 and pg_catalog.strpos(updated_by, '@') = 0)
);
comment on table sim.recognition_settings is 'Feedback recognition caps (Rewards Rules 1.5-interim, section 1A): awards per member per calendar month (Toronto) and during the pilot. Reversed awards do not count. Server only (SP-UX-002 v1.3, 20270126400000).';
insert into sim.recognition_settings (id) values (true);
alter table sim.recognition_settings enable row level security;
revoke all on table sim.recognition_settings from public, anon, authenticated, service_role;

create table sim.recognition_events (
  id               bigint generated always as identity primary key,
  award_id         bigint not null references sim.recognition_awards (id) on delete cascade,
  event            text not null check (event in ('awarded', 'reversed')),
  actor_id         uuid not null,
  reason           text not null check (char_length(reason) between 3 and 300),
  occurred_at      timestamptz not null default pg_catalog.now(),
  db_session_user  text not null default session_user
);
create index recognition_events_award on sim.recognition_events (award_id);
comment on table sim.recognition_events is 'Every feedback recognition award and reversal: who, why and when, append-only (SP-UX-002 v1.3, 20270126400000).';
alter table sim.recognition_events enable row level security;
revoke all on table sim.recognition_events from public, anon, authenticated, service_role;
create trigger recognition_events_append_only
  before update or delete on sim.recognition_events
  for each row when (pg_trigger_depth() = 0)
  execute function social.content_history_is_append_only();

-- ---------------------------------------------------------------------------
-- 3. Server functions

-- Whether an award still stands: its ledger entry exists and is not reversed.
create function sim.feedback_recognition_live(p_award bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from sim.points_ledger l
                 where l.source_key = 'feedback-recognition:' || p_award and l.reverses is null
                   and sim.award_state(l.id) = 'recognized');
$$;
comment on function sim.feedback_recognition_live(bigint) is 'True while a feedback recognition award has its recognized ledger entry and no reversal (20270126400000). Server only.';
revoke all on function sim.feedback_recognition_live(bigint) from public, anon, authenticated, service_role;

-- The points job: issues the ledger entry of one approved award. Reads only the award record and the rule in force.
create function sim.feedback_recognition_issue(p_award bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_award sim.recognition_awards%rowtype;
  v_version text;
  v_rule sim.point_rules%rowtype;
  v_key text := 'feedback-recognition:' || p_award;
  v_id bigint;
begin
  select * into v_award from sim.recognition_awards a where a.id = p_award;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select l.id into v_id from sim.points_ledger l where l.source_key = v_key;
  if v_id is not null then
    return v_id;
  end if;
  select s.rule_version into v_version from sim.reward_settings s where s.id;
  select * into v_rule from sim.point_rules r where r.version = v_version and r.action = 'feedback_recognition';
  -- Never redeemable, whatever the rule says: the entry must stay out of redemption and the fan pool.
  if not found or v_rule.redeemable or v_rule.points <> v_award.amount then
    raise exception 'not_available' using errcode = 'P0001', detail = 'The feedback recognition rule in force does not match the award.';
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  values (v_award.member_id, 'feedback_recognition', v_award.amount, false, 'recognized', v_version, v_key, null, null, false, false)
  on conflict (source_key) do nothing
  returning id into v_id;
  -- The ledger's own guards (official and sample accounts) drop an entry silently: never leave an award without one.
  if v_id is null then
    raise exception 'not_eligible' using errcode = 'P0001', detail = 'The points could not be recorded for this account.';
  end if;
  return v_id;
end;
$$;
comment on function sim.feedback_recognition_issue(bigint) is 'The feedback recognition points job (20270126400000): writes the one recognized, non-redeemable ledger entry of an approved award (source key feedback-recognition:<award id>), from sim.recognition_awards and the rule in force only, never ops.feedback. Idempotent. Server only.';
revoke all on function sim.feedback_recognition_issue(bigint) from public, anon, authenticated, service_role;

-- The award: eligibility, caps, the approval record, its audit entry and the ledger entry, in one transaction.
create function sim.feedback_recognition_award(p_member uuid, p_feedback uuid, p_related uuid[], p_actor uuid, p_reason text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_set sim.reward_settings%rowtype;
  v_caps sim.recognition_settings%rowtype;
  v_rule sim.point_rules%rowtype;
  v_month_start timestamptz;
  v_id bigint;
begin
  if not ops.feature_on('feedback_recognition') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_feedback is null or p_actor is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 or v_reason ~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]' then
    raise exception 'reason_required' using errcode = 'P0001', detail = 'Give a reason of 3 to 300 characters.';
  end if;
  select * into v_set from sim.reward_settings s where s.id;
  if v_set.paused then
    raise exception 'rewards_paused' using errcode = 'P0001';
  end if;
  -- While the goal-based Connection qualification is live, recognized points count toward it: refuse, so recognition
  -- never helps anyone qualify for simulated earnings (Rewards Rules 1.5-interim, section 1A).
  if v_set.unified_economy and not sim.legacy_content_retired() then
    raise exception 'not_available' using errcode = 'P0001', detail = 'Recognition is not available while the Connection qualification is in use.';
  end if;
  select * into v_rule from sim.point_rules r where r.version = v_set.rule_version and r.action = 'feedback_recognition';
  if not found or v_rule.redeemable or v_rule.points <= 0 then
    raise exception 'not_available' using errcode = 'P0001', detail = 'The point rule version in force has no feedback recognition.';
  end if;
  -- Who can receive it: a member in good standing with active access and every required document accepted.
  -- Splitpost-managed, official, team and test accounts are refused by app_founder_feedback_recognise, and the
  -- ledger's own guards (sample and official accounts) stay in force behind it (sim.feedback_recognition_issue).
  if p_member is null
     or not sim.eligible_member(p_member) or not sim.in_good_standing(p_member)
     or ops.member_standing(p_member) is not null
     or ops.policies_outstanding(p_member) then
    raise exception 'not_eligible' using errcode = 'P0001', detail = 'This account can''t receive recognition.';
  end if;

  -- One decision per member at a time, so the caps can't race.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.feedback_recognition:' || p_member::text, 0));

  -- Once per submission (the record is unique per feedback, reversed or not), and the first verified submission
  -- only: nothing linked to this one as a duplicate may already have been recognised.
  if exists (select 1 from sim.recognition_awards a where a.feedback_id = p_feedback)
     or exists (select 1 from sim.recognition_awards a where a.feedback_id = any (coalesce(p_related, '{}')) and sim.feedback_recognition_live(a.id)) then
    raise exception 'already_recognised' using errcode = 'P0001';
  end if;

  select * into v_caps from sim.recognition_settings c where c.id;
  v_month_start := pg_catalog.date_trunc('month', pg_catalog.now() at time zone v_caps.time_zone) at time zone v_caps.time_zone;
  if (select count(*) from sim.recognition_awards a
      where a.member_id = p_member and a.approved_at >= v_month_start and sim.feedback_recognition_live(a.id)) >= v_caps.monthly_cap then
    raise exception 'monthly_limit' using errcode = 'P0001', detail = 'This member was already recognised this month.';
  end if;
  if (select count(*) from sim.recognition_awards a
      where a.member_id = p_member and sim.feedback_recognition_live(a.id)) >= v_caps.pilot_cap then
    raise exception 'pilot_limit' using errcode = 'P0001', detail = 'This member has reached the recognition limit for the pilot.';
  end if;

  insert into sim.recognition_awards (member_id, feedback_id, amount, approved_by, reason)
  values (p_member, p_feedback, v_rule.points, p_actor, v_reason)
  returning id into v_id;
  insert into sim.recognition_events (award_id, event, actor_id, reason) values (v_id, 'awarded', p_actor, v_reason);
  perform sim.feedback_recognition_issue(v_id);
  return v_id;
end;
$$;
comment on function sim.feedback_recognition_award(uuid, uuid, uuid[], uuid, text) is 'Records a founder-approved feedback recognition award (eligibility, monthly and pilot caps, first verified submission only), audits it and issues its non-redeemable points, only while feedback_recognition is on (20270126400000). Called by app_founder_feedback_recognise. Server only.';
revoke all on function sim.feedback_recognition_award(uuid, uuid, uuid[], uuid, text) from public, anon, authenticated, service_role;

-- The reversal, through the normal path (sim.reverse), audited.
create function sim.feedback_recognition_reverse(p_feedback uuid, p_actor uuid, p_reason text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_id bigint;
begin
  if not ops.feature_on('feedback_recognition') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 or v_reason ~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]' then
    raise exception 'reason_required' using errcode = 'P0001', detail = 'Give a reason of 3 to 300 characters.';
  end if;
  select a.id into v_id from sim.recognition_awards a where a.feedback_id = p_feedback;
  if v_id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not sim.feedback_recognition_live(v_id) then
    raise exception 'already_reversed' using errcode = 'P0001';
  end if;
  perform sim.reverse('feedback-recognition:' || v_id, 'feedback-recognition-reversed:' || v_id);
  if sim.feedback_recognition_live(v_id) then
    raise exception 'not_available' using errcode = 'P0001', detail = 'The points could not be reversed.';
  end if;
  insert into sim.recognition_events (award_id, event, actor_id, reason) values (v_id, 'reversed', p_actor, v_reason);
  return v_id;
end;
$$;
comment on function sim.feedback_recognition_reverse(uuid, uuid, text) is 'Reverses the feedback recognition award of a submission through sim.reverse (a reversal entry; nothing edited), audited, only while feedback_recognition is on (20270126400000). Server only.';
revoke all on function sim.feedback_recognition_reverse(uuid, uuid, text) from public, anon, authenticated, service_role;

-- A member's own recognition points that stand (net of reversals), from the ledger.
create function sim.feedback_recognition_points(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'points', coalesce(sum(l.points), 0)::bigint,
    'awards', count(*) filter (where l.reverses is null and sim.award_state(l.id) = 'recognized'))
  from sim.points_ledger l
  where p_member is not null and l.member_id = p_member and l.action = 'feedback_recognition';
$$;
comment on function sim.feedback_recognition_points(uuid) is 'A member''s feedback recognition points that stand (awards minus reversals) and their number, from the ledger only (20270126400000). Server only.';
revoke all on function sim.feedback_recognition_points(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Founder and member functions

create function public.app_founder_feedback_recognise(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_status text;
  v_member uuid;
  v_related uuid[];
  v_award bigint;
begin
  if not ops.feature_on('feedback_recognition') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select f.status, f.submitter_id into v_status, v_member from ops.feedback f where f.id = p_id for update;
  if v_status is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_status = 'linked' then
    raise exception 'duplicate' using errcode = 'P0001', detail = 'Recognition goes to the first verified submission, not a linked duplicate.';
  end if;
  if v_status <> 'verified' then
    raise exception 'not_verified' using errcode = 'P0001', detail = 'Only a verified submission can be recognised.';
  end if;
  -- Never a Splitpost-managed (sample creator or synthetic), official, team (founder) or test (tester) account.
  if v_member is null or ops.is_managed(v_member) or social.is_official(v_member)
     or exists (select 1 from ops.member_access a where a.user_id = v_member and a.cohort in ('founder', 'tester')) then
    raise exception 'not_eligible' using errcode = 'P0001', detail = 'This account can''t receive recognition.';
  end if;
  -- The submissions linked to this one as duplicates: none of them may already be recognised.
  select coalesce(pg_catalog.array_agg(f.id), '{}') into v_related from ops.feedback f where f.duplicate_of = p_id;
  v_award := sim.feedback_recognition_award(v_member, p_id, v_related, v_uid, p_reason);
  update ops.feedback set status = 'recognised', updated_at = pg_catalog.now() where id = p_id;
  insert into ops.feedback_actions (feedback_id, actor_id, actor_label, action, from_status, to_status, detail)
  values (p_id, v_uid, 'founder', 'status_changed', v_status, 'recognised', 'Recognition award ' || v_award);
  return pg_catalog.jsonb_build_object('award', v_award, 'status', 'recognised');
end;
$$;
comment on function public.app_founder_feedback_recognise(uuid, text) is 'Founder only, while feedback_recognition is on: recognises a verified, first (not linked) feedback submission with the feedback_recognition points of the rule in force (non-redeemable, under Recognized), with a reason; caps, eligibility and audit in sim.feedback_recognition_award (SP-UX-002 v1.3, 20270126400000).';
revoke all on function public.app_founder_feedback_recognise(uuid, text) from public, anon;
grant execute on function public.app_founder_feedback_recognise(uuid, text) to authenticated;

create function public.app_founder_feedback_recognition_reverse(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_status text;
  v_award bigint;
begin
  if not ops.feature_on('feedback_recognition') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select f.status into v_status from ops.feedback f where f.id = p_id for update;
  if v_status is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_award := sim.feedback_recognition_reverse(p_id, v_uid, p_reason);
  -- The member no longer sees it as recognised: back to verified (the award record and its reversal are kept).
  if v_status = 'recognised' then
    update ops.feedback set status = 'verified', updated_at = pg_catalog.now() where id = p_id;
    insert into ops.feedback_actions (feedback_id, actor_id, actor_label, action, from_status, to_status, detail)
    values (p_id, v_uid, 'founder', 'status_changed', v_status, 'verified', 'Recognition award ' || v_award || ' reversed');
  end if;
end;
$$;
comment on function public.app_founder_feedback_recognition_reverse(uuid, text) is 'Founder only, while feedback_recognition is on: reverses a submission''s recognition award through the normal reversal path, with a reason, recorded (SP-UX-002 v1.3, 20270126400000).';
revoke all on function public.app_founder_feedback_recognition_reverse(uuid, text) from public, anon;
grant execute on function public.app_founder_feedback_recognition_reverse(uuid, text) to authenticated;

create function public.app_my_feedback_recognition()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('feedback_recognition') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  return sim.feedback_recognition_points(v_uid);
end;
$$;
comment on function public.app_my_feedback_recognition() is 'The signed-in member''s own feedback recognition points that stand (part of Recognized, never reward-eligible) and how many awards, while feedback_recognition is on (SP-UX-002 v1.3, 20270126400000).';
revoke all on function public.app_my_feedback_recognition() from public, anon;
grant execute on function public.app_my_feedback_recognition() to authenticated;
