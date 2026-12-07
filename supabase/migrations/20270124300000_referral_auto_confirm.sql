-- Automatic confirmation of legitimate qualified referrals (founder request of
-- December 7, 2026). Held from member Production until the founder authorizes
-- its release (supabase/members-held-migrations.txt), and inactive everywhere
-- until the founder turns its switch on: activating an economic rule is
-- reserved to the founder.
--
-- Today every qualified referral (one 10 CP award per joiner, 20270117000000)
-- waits as pending_review until the founder approves or rejects it on the
-- referral review page (public.app_founder_review_referral). With the switch
-- on, a referral whose qualification and integrity checks all pass is
-- confirmed at once, through the same decision, by the system; one with a
-- concern stays pending for the founder, with the reasons recorded.
--
--   1. ops.feature_switches gains `referral_auto_confirm`, created OFF.
--      Changed only by the founder through public.app_founder_set_switch
--      (reason recorded in ops.feature_switch_events), like every switch.
--      While it is off nothing below acts: referrals wait for the founder
--      exactly as before.
--   2. sim.review_referral(award, approve, actor): the one decision on a
--      pending qualified referral, the body public.app_founder_review_referral
--      had (20261205000000), now with a per-award transaction lock, so a
--      decision is taken at most once whoever takes it and however many try at
--      the same time. It writes the same ledger row as before: status approved
--      (0 points) or rejected (the points reversed), reverses = the award,
--      source key 'review:<award>:<actor>' (the founder's account id, as
--      before, or 'system'). public.app_founder_review_referral calls it with
--      the founder's id and answers exactly as before (not_found when the
--      award is not pending).
--   3. sim.referral_auto_confirm_concerns(award): the reasons a referral must
--      stay with the founder (empty: none). Only signals Splitpost already
--      holds; nothing new is collected or stored about anyone:
--        earlier_rules           not the consolidated 10 CP referral award
--                                (an award under earlier rules stays manual);
--        attribution_mismatch    the joiner's registration is not a referral
--                                registration by this referrer;
--        self_referral           the referrer is the joiner, or both accounts
--                                use the same mailbox (case, a +tag and, for
--                                Gmail, dots ignored);
--        referrer_removed        the referrer's account is deleted, or their
--                                membership ended or expired;
--        joiner_removed          the same for the person who joined;
--        email_unconfirmed       either account's email is not confirmed;
--        adult_unconfirmed       the joiner has no 18+ confirmation;
--        policies_not_accepted   either has a required document version not
--                                accepted (ops.policies_outstanding);
--        suspended               either is under an active suspension;
--        official_account        either is the official Splitpost account
--                                (sample and synthetic accounts are not told
--                                apart here, founder decisions F10 to F12:
--                                sim.sample_award_guard already stops awards
--                                to sample creators);
--        integrity_flag          an integrity flag links the two accounts
--                                (sim.integrity_flags, either direction);
--        award_held              the award is on an unreleased hold.
--      Volume is never a concern: no cap, and the referral_lockstep flag
--      (several joiners through one referrer within an hour, which names no
--      second account) does not hold a referral. Being the founder is not a
--      concern either (founder decision D1): the founder's referrals meet the
--      same rules as everyone's and confirm the same way when nothing is
--      flagged.
--   4. sim.referral_auto_confirm(award, by): with the switch on and rewards
--      not paused, confirms a pending referral with no concern through
--      sim.review_referral(award, true, 'system'), or records its concerns in
--      sim.referral_escalations (append-only; a new row only when the reasons
--      change) and leaves it pending.
--   5. The moment: an after insert trigger on sim.points_ledger, for a new
--      pending qualified referral award, in the same transaction as the
--      joiner's first follow that completes the qualification (sim.capture).
--      No schedule.
--   6. ops.reconcile_referral_auto_confirm(actor, reason): owner only (SQL
--      Editor), one-shot and re-runnable for referrals already waiting:
--      refuses unless the switch is on and rewards are not paused; one run at
--      a time; each pending referral goes through step 4; approved, rejected
--      and reversed ones are never touched. Recorded in
--      sim.referral_reconciliations with its report. A second run confirms
--      nothing twice: a confirmed referral is no longer pending, and the
--      system's decision key 'review:<award>:system' is unique in the ledger.
--   7. public.app_founder_referral_queue gains review_reasons (the latest
--      recorded concerns, or null), so the review page can say why a referral
--      is waiting, and founder_related. Same name and arguments; the first
--      five columns unchanged (an award whose key names no joiner now reads
--      the joiner as null instead of failing the whole queue).
--   8. Founder-related referrals (founder decision D1): the referrer or the
--      joiner is the founder (the launch founder or the founder cohort),
--      sim.referral_founder_related(award). They stay identifiable: a
--      founder_related column in the queue and founder_related counts in the
--      reconciliation report. Conflict of interest: once such a referral has
--      a concern (kept for review, or any concern while the switch is off),
--      public.app_founder_review_referral refuses to approve it
--      (founder_conflict); declining stays allowed. Its approval is possible
--      only through ops.approve_founder_referral(award, actor, justification),
--      owner only (SQL Editor; no API role), which writes the same decision
--      through sim.review_referral (key review:<award>:owner-<actor>) and
--      records the written justification in sim.founder_referral_approvals
--      (append-only).
--
-- Unchanged: the 10 CP value, the attribution (the registration link, first
-- touch), the one award per joiner (the unique key 'referral:<joiner>'),
-- issuance, settlement eligibility (a confirmed referral enters the pool when
-- it is confirmed, as with the founder's approval), the founder's approve and
-- reject, and the emergency pause.
--
-- Forward compatible (docs/RELEASE-GOVERNANCE.md rule 2): no function the app
-- calls loses an argument or a column. Held from member Production until the
-- founder authorizes its release and its activation.
-- Rollback (staging only): scripts/db/staging-rollback-referral-auto-confirm.sql.

-- ---------------------------------------------------------------------------
-- 1. The switch, OFF (the list of switch names is read from the constraint and extended).

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('referral_auto_confirm' = any (v_list)) then
    v_list := v_list || 'referral_auto_confirm'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('referral_auto_confirm', false);

-- ---------------------------------------------------------------------------
-- Records

create table sim.referral_escalations (
  id           bigint generated always as identity primary key,
  award_id     bigint not null references sim.points_ledger (id),
  reasons      text[] not null check (pg_catalog.cardinality(reasons) > 0 and reasons <@ array[
                 'earlier_rules', 'attribution_mismatch', 'self_referral', 'referrer_removed', 'joiner_removed',
                 'email_unconfirmed', 'adult_unconfirmed', 'policies_not_accepted', 'suspended', 'official_account',
                 'integrity_flag', 'award_held']::text[]),
  detected_by  text not null check (detected_by in ('auto', 'reconciliation')),
  created_at   timestamptz not null default pg_catalog.now()
);
comment on table sim.referral_escalations is 'Qualified referrals kept for the founder''s review by the automatic confirmation (20270124300000), with the reasons (codes only) and when they were found. A new row only when the reasons change. Append-only.';
create index referral_escalations_by_award on sim.referral_escalations (award_id, id desc);
create trigger referral_escalations_append_only before update or delete on sim.referral_escalations
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
alter table sim.referral_escalations enable row level security;
revoke all on table sim.referral_escalations from public, anon, authenticated, service_role;

create table sim.referral_reconciliations (
  id         bigint generated always as identity primary key,
  actor      text not null check (actor ~ '^[a-z][a-z0-9._-]{1,39}$'),
  reason     text not null check (char_length(reason) between 3 and 300),
  report     jsonb not null,
  ran_at     timestamptz not null default pg_catalog.now()
);
comment on table sim.referral_reconciliations is 'Every run of ops.reconcile_referral_auto_confirm (20270124300000): who, why, when, and what it confirmed or kept for review (award ids and counts only). Append-only.';
create trigger referral_reconciliations_append_only before update or delete on sim.referral_reconciliations
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
alter table sim.referral_reconciliations enable row level security;
revoke all on table sim.referral_reconciliations from public, anon, authenticated, service_role;

create table sim.founder_referral_approvals (
  id             bigint generated always as identity primary key,
  award_id       bigint not null unique references sim.points_ledger (id),
  decision_id    bigint not null unique references sim.points_ledger (id),
  actor          text not null check (actor ~ '^[a-z][a-z0-9-]{1,39}$'),
  justification  text not null check (char_length(justification) between 20 and 2000),
  concerns       text[] not null,
  approved_at    timestamptz not null default pg_catalog.now()
);
comment on table sim.founder_referral_approvals is 'Founder-related referrals with a concern approved through ops.approve_founder_referral (20270124300000, founder decision D1): who, the written justification, the concerns at the time, and the decision row. Append-only.';
create trigger founder_referral_approvals_append_only before update or delete on sim.founder_referral_approvals
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
alter table sim.founder_referral_approvals enable row level security;
revoke all on table sim.founder_referral_approvals from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The one decision on a pending qualified referral

create function sim.review_referral(p_award bigint, p_approve boolean, p_actor text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_award sim.points_ledger%rowtype;
begin
  if p_award is null or p_approve is null or p_actor is null or p_actor !~ '^[a-z0-9][a-z0-9-]{0,63}$' then
    return false;
  end if;
  -- One decision per award: whoever decides (the founder, the automatic confirmation, a reconciliation) waits here
  -- for any other decision on the same award, then sees it.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.referral_review:' || p_award::text, 0));
  select * into v_award from sim.points_ledger l where l.id = p_award and l.action = 'qualified_referral' and l.reverses is null;
  if not found or sim.award_state(v_award.id) <> 'pending_review' then
    return false;
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, reverses)
  values (v_award.member_id, v_award.action, case when p_approve then 0 else -v_award.points end, true,
          case when p_approve then 'approved' else 'rejected' end, v_award.rule_version,
          'review:' || v_award.id || ':' || p_actor, v_award.creator_id, null, v_award.id);
  return true;
end;
$$;
comment on function sim.review_referral(bigint, boolean, text) is 'The one decision on a pending qualified referral (20270124300000): approves (0 points, status approved) or rejects (the points reversed) with the ledger row app_founder_review_referral always wrote, key review:<award>:<actor> (the founder''s account id, or system). At most once per award, under a per-award lock. False when the award is not pending. Server use only.';
revoke all on function sim.review_referral(bigint, boolean, text) from public, anon, authenticated, service_role;

-- Whether the referrer or the joiner of a referral award is the founder (the launch founder or the founder cohort).
create function sim.referral_founder_related(p_award bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select bool_or(p.id is not null
                   and (p.id = (select s.founder_user_id from ops.member_launch_settings s where s.id)
                        or exists (select 1 from ops.member_access a where a.user_id = p.id and a.cohort = 'founder')))
    from sim.points_ledger l
    cross join lateral (values (l.member_id),
                               (pg_catalog.substring(l.source_key, '^referral:([0-9a-f-]{36})$')::uuid)) p(id)
    where l.id = p_award and l.action = 'qualified_referral' and l.reverses is null), false);
$$;
comment on function sim.referral_founder_related(bigint) is 'Whether the referrer or the joiner of a qualified referral award is the founder (launch founder or founder cohort), 20270124300000, founder decision D1. Server use only.';
revoke all on function sim.referral_founder_related(bigint) from public, anon, authenticated, service_role;

create or replace function public.app_founder_review_referral(p_award bigint, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  -- Conflict of interest (D1): a founder-related referral with a concern is approved only through
  -- the owner approval (approve_founder_referral), with a written justification. Declining stays here.
  if p_approve and sim.referral_founder_related(p_award)
     and sim.award_state(p_award) = 'pending_review'
     and (exists (select 1 from sim.referral_escalations e where e.award_id = p_award)
          or pg_catalog.cardinality(coalesce(sim.referral_auto_confirm_concerns(p_award), '{}')) > 0) then
    raise exception 'founder_conflict' using errcode = 'P0001',
      detail = 'This referral involves the founder and was kept for review: it can be declined here; approving it needs the owner approval (approve_founder_referral, SQL Editor) with a written justification.';
  end if;
  if not sim.review_referral(p_award, p_approve, v_uid::text) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;
comment on function public.app_founder_review_referral(bigint, boolean) is 'Founder: approves or rejects a pending qualified referral (recorded as a ledger row; rejection reverses the points), through sim.review_referral (20270124300000): one decision per award. Refuses to approve a founder-related referral kept for review (founder_conflict, D1).';

-- ---------------------------------------------------------------------------
-- 3. The concerns that keep a referral with the founder

-- One mailbox: lower case, a +tag dropped, and for Gmail the dots dropped and googlemail.com read as gmail.com.
create function sim.referral_mailbox(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_email is null or pg_catalog.strpos(p_email, '@') = 0 then null else
    (select case when x.domain in ('gmail.com', 'googlemail.com')
                 then pg_catalog.replace(x.local, '.', '') || '@gmail.com'
                 else x.local || '@' || x.domain end
     from (select pg_catalog.split_part(pg_catalog.split_part(e, '@', 1), '+', 1) as local,
                  pg_catalog.split_part(e, '@', 2) as domain
           from (select pg_catalog.lower(pg_catalog.btrim(p_email)) as e) y) x)
  end;
$$;
revoke all on function sim.referral_mailbox(text) from public, anon, authenticated, service_role;

create function sim.referral_auto_confirm_concerns(p_award bigint)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l sim.points_ledger%rowtype;
  v_joiner uuid;
  v_reg ops.registrations%rowtype;
  c text[] := '{}';
  p uuid;
begin
  select * into l from sim.points_ledger x where x.id = p_award and x.action = 'qualified_referral' and x.reverses is null;
  if not found then
    return null;
  end if;
  -- The consolidated referral (20270117000000: one award of 10 CP, reward-eligible, written by sim.referral_award).
  if not (l.economy and l.points = 10 and l.redeemable and l.post_id is null and not l.clique) then
    c := c || 'earlier_rules'::text;
  end if;
  v_joiner := pg_catalog.substring(l.source_key, '^referral:([0-9a-f-]{36})$')::uuid;
  select * into v_reg from ops.registrations r where r.user_id = v_joiner;
  if v_joiner is null or v_reg.user_id is null or v_reg.kind <> 'referral' or v_reg.referrer_id is distinct from l.member_id then
    c := c || 'attribution_mismatch'::text;
  end if;
  if l.member_id is not null and v_joiner is not null
     and (l.member_id = v_joiner
          or (select sim.referral_mailbox(u.email) from auth.users u where u.id = l.member_id)
             = (select sim.referral_mailbox(u.email) from auth.users u where u.id = v_joiner)) then
    c := c || 'self_referral'::text;
  end if;
  foreach p in array array[l.member_id, v_joiner] loop
    if p is null or not exists (select 1 from auth.users u where u.id = p)
       or not exists (select 1 from ops.member_access a where a.user_id = p and a.status = 'active'
                        and (a.expires_at is null or a.expires_at > pg_catalog.now())) then
      c := c || case when p is not distinct from l.member_id then 'referrer_removed' else 'joiner_removed' end;
      continue;
    end if;
    if exists (select 1 from auth.users u where u.id = p and u.email_confirmed_at is null) then
      c := c || 'email_unconfirmed'::text;
    end if;
    if p = v_joiner and not exists (select 1 from ops.age_attestations a where a.user_id = p) then
      c := c || 'adult_unconfirmed'::text;
    end if;
    if ops.policies_outstanding(p) then
      c := c || 'policies_not_accepted'::text;
    end if;
    if exists (select 1 from ops.enforcements e
               where e.member_id = p and e.level = 'suspension'
                 and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                 and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id)) then
      c := c || 'suspended'::text;
    end if;
    if social.is_official(p) then
      c := c || 'official_account'::text;
    end if;
  end loop;
  if l.member_id is not null and v_joiner is not null
     and exists (select 1 from sim.integrity_flags f
                 where (f.member_id = l.member_id and f.other_id = v_joiner) or (f.member_id = v_joiner and f.other_id = l.member_id)) then
    c := c || 'integrity_flag'::text;
  end if;
  if sim.award_held(l.id) then
    c := c || 'award_held'::text;
  end if;
  return array(select distinct x from unnest(c) x order by x);
end;
$$;
comment on function sim.referral_auto_confirm_concerns(bigint) is 'The reasons a pending qualified referral stays with the founder (20270124300000), as sorted codes; empty when every qualification and integrity check passes; null when the id is not a qualified referral award. Reads only what Splitpost already holds; volume is never a concern. Server use only.';
revoke all on function sim.referral_auto_confirm_concerns(bigint) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Confirm, or keep for the founder with the reasons

create function sim.referral_auto_confirm(p_award bigint, p_by text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_concerns text[];
  v_last text[];
begin
  if not ops.feature_on('referral_auto_confirm') or coalesce((select s.paused from sim.reward_settings s where s.id), true) then
    return 'off';
  end if;
  v_concerns := sim.referral_auto_confirm_concerns(p_award);
  if v_concerns is null then
    return 'not_found';
  end if;
  if pg_catalog.cardinality(v_concerns) = 0 then
    return case when sim.review_referral(p_award, true, 'system') then 'confirmed' else 'already_decided' end;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.referral_review:' || p_award::text, 0));
  if sim.award_state(p_award) <> 'pending_review' then
    return 'already_decided';
  end if;
  select e.reasons into v_last from sim.referral_escalations e where e.award_id = p_award order by e.id desc limit 1;
  if v_last is distinct from v_concerns then
    insert into sim.referral_escalations (award_id, reasons, detected_by) values (p_award, v_concerns, p_by);
  end if;
  return 'escalated';
end;
$$;
comment on function sim.referral_auto_confirm(bigint, text) is 'While referral_auto_confirm is on and rewards are not paused (20270124300000): confirms a pending qualified referral with no concern through sim.review_referral(award, true, ''system''), or records its concerns in sim.referral_escalations and leaves it pending for the founder. Answers confirmed, escalated, already_decided, not_found or off. Server use only.';
revoke all on function sim.referral_auto_confirm(bigint, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The moment the last requirement is met: the award is written by the joiner's first follow (sim.capture)

create function sim.referral_auto_confirm_on_award()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if ops.feature_on('referral_auto_confirm') then
    perform sim.referral_auto_confirm(new.id, 'auto');
  end if;
  return null;
end;
$$;
revoke all on function sim.referral_auto_confirm_on_award() from public, anon, authenticated, service_role;
create trigger referral_auto_confirm after insert on sim.points_ledger
for each row when (new.action = 'qualified_referral' and new.reverses is null and new.status = 'pending_review')
execute function sim.referral_auto_confirm_on_award();

-- ---------------------------------------------------------------------------
-- 6. The reconciliation of referrals already waiting (owner only)

create function ops.reconcile_referral_auto_confirm(p_actor text, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  r record;
  v text;
  n_considered integer := 0;
  n_already integer := 0;
  v_confirmed bigint[] := '{}';
  v_escalated bigint[] := '{}';
  v_report jsonb;
  v_run bigint;
begin
  if p_actor is null or p_actor !~ '^[a-z][a-z0-9._-]{1,39}$' then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Name who is running it (a short label, not an email).';
  end if;
  if char_length(v_reason) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if not ops.feature_on('referral_auto_confirm') then
    raise exception 'referral_auto_confirm_off' using errcode = 'P0001',
      detail = 'The founder turns the referral_auto_confirm switch on first (app_founder_set_switch); nothing was changed.';
  end if;
  if coalesce((select s.paused from sim.reward_settings s where s.id), true) then
    raise exception 'rewards_paused' using errcode = 'P0001', detail = 'Rewards are paused; nothing was changed.';
  end if;
  -- One run at a time.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.referral_reconcile', 0));
  for r in select l.id from sim.points_ledger l
           where l.action = 'qualified_referral' and l.reverses is null and sim.award_state(l.id) = 'pending_review'
           order by l.id loop
    n_considered := n_considered + 1;
    v := sim.referral_auto_confirm(r.id, 'reconciliation');
    if v = 'confirmed' then
      v_confirmed := v_confirmed || r.id;
    elsif v = 'escalated' then
      v_escalated := v_escalated || r.id;
    else
      n_already := n_already + 1;
    end if;
  end loop;
  v_report := pg_catalog.jsonb_build_object(
    'founder_related', pg_catalog.jsonb_build_object(
      'confirmed', (select count(*) from unnest(v_confirmed) a(id) where sim.referral_founder_related(a.id)),
      'kept_for_review', (select count(*) from unnest(v_escalated) a(id) where sim.referral_founder_related(a.id))),
    'considered', n_considered,
    'confirmed', pg_catalog.cardinality(v_confirmed),
    'kept_for_review', pg_catalog.cardinality(v_escalated),
    'already_decided', n_already,
    'confirmed_awards', pg_catalog.to_jsonb(v_confirmed),
    'kept_awards', pg_catalog.to_jsonb(v_escalated),
    'kept_by_reason', coalesce((select pg_catalog.jsonb_object_agg(x.reason, x.n) from (
                         select u.reason, count(*) as n
                         from unnest(v_escalated) a(id)
                         cross join lateral (select e.reasons from sim.referral_escalations e where e.award_id = a.id order by e.id desc limit 1) e
                         cross join lateral unnest(e.reasons) u(reason)
                         group by u.reason) x), '{}'::jsonb));
  insert into sim.referral_reconciliations (actor, reason, report) values (p_actor, pg_catalog.left(v_reason, 300), v_report)
  returning id into v_run;
  return v_report || pg_catalog.jsonb_build_object('run', v_run);
end;
$$;
comment on function ops.reconcile_referral_auto_confirm(text, text) is 'Owner only (SQL Editor), 20270124300000: confirms every pending qualified referral that now passes every check, through the same decision as the automatic confirmation, and records the concerns of the rest (kept for the founder). Refuses unless referral_auto_confirm is on and rewards are not paused. One run at a time; re-runnable: a confirmed, approved, rejected or reversed referral is never touched again. Recorded in sim.referral_reconciliations.';
revoke all on function ops.reconcile_referral_auto_confirm(text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. The founder's queue says why a referral is waiting

drop function public.app_founder_referral_queue();
create function public.app_founder_referral_queue()
returns table (award_id bigint, referrer_username text, referred_username text, first_follow_username text, created_at timestamptz,
               review_reasons text[], founder_related boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform v_uid;
  return query
  select l.id, rp.username,
         (select p.username from social.visible_members p where p.id = pg_catalog.substring(l.source_key, '^referral:([0-9a-f-]{36})$')::uuid),
         cp.username, l.created_at,
         (select e.reasons from sim.referral_escalations e where e.award_id = l.id order by e.id desc limit 1),
         sim.referral_founder_related(l.id)
  from sim.points_ledger l
  left join social.visible_members rp on rp.id = l.member_id
  left join social.visible_members cp on cp.id = l.creator_id
  where l.action = 'qualified_referral' and l.reverses is null and sim.award_state(l.id) = 'pending_review'
  order by l.id;
end;
$$;
comment on function public.app_founder_referral_queue() is 'Founder: qualified referrals waiting for review, oldest first, with review_reasons: why the automatic confirmation kept it for the founder (20270124300000), or null; and founder_related: the referrer or the joiner is the founder (D1).';
revoke all on function public.app_founder_referral_queue() from public, anon;
grant execute on function public.app_founder_referral_queue() to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Approving a founder-related referral with a concern (owner only, D1)

create function ops.approve_founder_referral(p_award bigint, p_actor text, p_justification text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_just text := pg_catalog.btrim(coalesce(p_justification, ''));
  v_concerns text[];
  v_decision bigint;
begin
  if p_actor is null or p_actor !~ '^[a-z][a-z0-9-]{1,39}$' then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Name who is approving it (a short label, not an email).';
  end if;
  if char_length(v_just) < 20 or char_length(v_just) > 2000 then
    raise exception 'justification_required' using errcode = 'P0001', detail = 'A written justification of 20 to 2000 characters is required; nothing was changed.';
  end if;
  if not sim.referral_founder_related(p_award) then
    raise exception 'not_founder_related' using errcode = 'P0001', detail = 'Only a referral involving the founder is approved here; nothing was changed.';
  end if;
  v_concerns := coalesce((select e.reasons from sim.referral_escalations e where e.award_id = p_award order by e.id desc limit 1),
                         sim.referral_auto_confirm_concerns(p_award), '{}');
  if not sim.review_referral(p_award, true, 'owner-' || p_actor) then
    raise exception 'not_found' using errcode = 'P0001', detail = 'The referral is not waiting for a decision; nothing was changed.';
  end if;
  select d.id into v_decision from sim.points_ledger d where d.reverses = p_award and d.source_key = 'review:' || p_award || ':owner-' || p_actor;
  insert into sim.founder_referral_approvals (award_id, decision_id, actor, justification, concerns)
  values (p_award, v_decision, p_actor, v_just, v_concerns);
  return pg_catalog.jsonb_build_object('award_id', p_award, 'decision_id', v_decision, 'concerns', v_concerns);
end;
$$;
comment on function ops.approve_founder_referral(bigint, text, text) is 'Owner only (SQL Editor), 20270124300000, founder decision D1: approves a pending founder-related referral (one the founder may not approve in the app because it was kept for review) through sim.review_referral, key review:<award>:owner-<actor>, and records the written justification in sim.founder_referral_approvals.';
revoke all on function ops.approve_founder_referral(bigint, text, text) from public, anon, authenticated, service_role;
