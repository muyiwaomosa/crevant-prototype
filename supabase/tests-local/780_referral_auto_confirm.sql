-- TEST ONLY (throwaway databases). Automatic confirmation of legitimate qualified referrals (20270124300000).
-- One transaction, rolled back at the end. After the handover (the consolidated 10 CP referral, 20270117000000):
--
--   A  switch off: a qualified referral waits for the founder exactly as before (no decision, no escalation);
--   B  switch on (the founder's own switch, recorded): the joiner's first follow confirms it at once, through the same
--      decision as the founder's (status approved, 0 points, reverses the award, key review:<award>:system); 10 CP,
--      in the pool; a repeat call, a second follow or the founder's late approval decides nothing twice;
--   C  each integrity or eligibility concern keeps the referral pending for the founder with its reason recorded
--      (self referral by a shared mailbox, an integrity flag between the two, a suspension, the official account,
--      attribution, no 18+ confirmation, an unconfirmed email, documents not accepted, earlier rules), and the founder's
--      queue says why; being the founder is no concern (D1): the founder's own referral with nothing flagged confirms;
--   C2 the founder's conflict of interest (D1): a founder-related referral kept for review cannot be approved in the
--      app (founder_conflict), only by the owner approval with a written justification (recorded); declining stays;
--   D  no cap: 30 joiners through one referrer within a minute are all confirmed, and the referral lockstep flag that
--      volume raises holds nothing;
--   E  the reconciliation: refuses while the switch is off or rewards are paused; confirms the referrals already
--      waiting that qualify, keeps the rest with reasons (joiner or referrer removed, a hold), never touches one the
--      founder decided; a second run confirms nothing twice and records no new escalation; the founder can still
--      decide a kept one; every run is recorded;
--   F  the founder declines a founder-related referral kept for review; every award has at most one decision;
--      switch off again: back to the founder only.
--
--   F 0001 founder   R 0004 referrer   Q 0005 second referrer   C 0010 creator   J 0101.. joiners
\set ON_ERROR_STOP on
\set QUIET on
select to_regprocedure('ops.reconcile_referral_auto_confirm(text, text)') is not null as applies \gset
\if :applies
\else
\echo 'Skipped 780_referral_auto_confirm.sql: 20270124300000 is not applied here.'
\quit
\endif
\o /dev/null
begin;
-- 0109 has no 18+ confirmation: the test setup's automatic one is left out here (rolled back).
drop trigger if exists zz_test_auto_attest on ops.member_access;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000c78' || n)::uuid $$;
create temp table rf_joiners (n text primary key);
insert into rf_joiners select n from unnest(array['0101', '0102', '0103', '0104', '0105', '0106', '0107', '0108', '0109', '0110',
                                                  '0111', '0112', '0113', '0114', '0301', '0302', '0303', '0304', '0305', '0401']) n;
insert into rf_joiners select lpad((200 + g)::text, 4, '0') from generate_series(1, 31) g;
grant select on rf_joiners to public;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), case when n = '0103' then 'RF-0004+second@Example.test' else 'rf-' || n || '@example.test' end,
       now(), '{}'
from (select unnest(array['0001', '0004', '0005', '0010']) n union all select n from rf_joiners) x;
reset role;
update public.profiles set username = 'rf_' || right(id::text, 4), display_name = 'Rf ' || right(id::text, 4)
where id::text like '00000000-0000-4000-8000-00000c78%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.set_policy_requirements('founder', null, null, null, null, 'rf test: none required');
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'rf-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'rf-test')
from (select unnest(array['0004', '0005', '0010']) n union all select n from rf_joiners) x;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test'
from (select unnest(array['0001', '0004', '0005', '0010']) n union all select n from rf_joiners where n <> '0109') x
on conflict do nothing;
-- 0110's email is not confirmed (after its grant, which needs a confirmed account).
update auth.users set email_confirmed_at = null where id = pg_temp.u('0110');
update sim.reward_settings set paused = false where id;
-- Registrations through referral links for creator C: R's, except 0107, 0112 and 0113 (the founder's) and 0305 (Q's). 0108 has none.
insert into ops.registrations (user_id, kind, referrer_id, creator_id, cohort, account_created_at)
select pg_temp.u(n), 'referral',
       case when n in ('0107', '0112', '0113') then pg_temp.u('0001') when n = '0305' then pg_temp.u('0005') else pg_temp.u('0004') end,
       pg_temp.u('0010'), 'fan', now()
from rf_joiners where n <> '0108';
-- The handover (as enabling clique_loyalty records it; owner, test only).
select set_config('sim.legacy_handover_change', 'on', true);
update sim.legacy_handover set retired_at = now(), retired_by = 'test', retired_reason = 'referral auto confirm test', updated_at = now() where id;
select set_config('sim.legacy_handover_change', '', true);

create function pg_temp.follow(j text) returns void language sql as $$
  insert into social.follow_events (follower_id, creator_id, action) values (pg_temp.u(j), pg_temp.u('0010'), 'followed') $$;
create function pg_temp.ref(j text) returns sim.points_ledger language sql stable as $$
  select * from sim.points_ledger where source_key = 'referral:' || pg_temp.u(j) and reverses is null $$;
create function pg_temp.decisions(j text) returns text language sql stable as $$
  select coalesce(string_agg(d.status || '@' || split_part(d.source_key, ':', 3), ',' order by d.id), '')
  from sim.points_ledger d where d.reverses = (pg_temp.ref(j)).id and d.status in ('approved', 'rejected') $$;
create function pg_temp.reasons(j text) returns text[] language sql stable as $$
  select e.reasons from sim.referral_escalations e where e.award_id = (pg_temp.ref(j)).id order by e.id desc limit 1 $$;
create function pg_temp.as_founder(p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0001'), 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute 'select to_jsonb(x) from (' || p_sql || ') s(x)' into v;
  perform set_config('role', 'postgres', true);
  return v;
exception when others then
  perform set_config('role', 'postgres', true);
  raise;
end $$;
\o

-- ---------------------------------------------------------------------------
-- A. Switch off (as created): exactly as before.
do $$
begin
  if ops.feature_on('referral_auto_confirm') or not exists (select 1 from ops.feature_switches where feature = 'referral_auto_confirm') then
    raise exception 'FAIL: referral auto confirm: the switch is not created off';
  end if;
  perform pg_temp.follow('0101');
  if (pg_temp.ref('0101')).points <> 10 or sim.award_state((pg_temp.ref('0101')).id) <> 'pending_review' or pg_temp.decisions('0101') <> ''
     or exists (select 1 from sim.referral_escalations e where e.award_id = (pg_temp.ref('0101')).id)
     or sim.referral_auto_confirm((pg_temp.ref('0101')).id, 'auto') <> 'off' then
    raise exception 'FAIL: referral auto confirm: with the switch off a referral did not wait for the founder exactly as before';
  end if;
  raise notice 'PASS: referral auto confirm: with the switch off a qualified referral waits for the founder exactly as before (no decision, no escalation)';
end $$;

-- ---------------------------------------------------------------------------
-- B. The founder turns it on; the first follow confirms the referral at once.
do $$
declare a sim.points_ledger; d sim.points_ledger; e text;
begin
  perform pg_temp.as_founder($q$select public.app_founder_set_switch('referral_auto_confirm', true, 'rf test: confirm legitimate referrals')$q$);
  if not ops.feature_on('referral_auto_confirm')
     or not exists (select 1 from ops.feature_switch_events where feature = 'referral_auto_confirm' and enabled
                    and changed_by = 'founder:' || pg_temp.u('0001') and reason = 'rf test: confirm legitimate referrals') then
    raise exception 'FAIL: referral auto confirm: the founder''s switch change is not recorded';
  end if;
  perform pg_temp.follow('0102');
  a := pg_temp.ref('0102');
  select * into d from sim.points_ledger where reverses = a.id;
  if a.points <> 10 or not a.redeemable or sim.award_state(a.id) <> 'approved' or d.status <> 'approved' or d.points <> 0
     or d.member_id <> pg_temp.u('0004') or d.source_key <> 'review:' || a.id || ':system' or not d.redeemable
     or not sim.in_pool(a.id) or (select o.points from sim.outstanding() o where o.member_id = pg_temp.u('0004')) < 10
     or exists (select 1 from sim.referral_escalations where award_id = a.id) then
    raise exception 'FAIL: referral auto confirm: the first follow did not confirm it through the founder''s decision: % %', a, d;
  end if;
  -- Exactly once: a repeat call, a second follow, the founder too late.
  if sim.referral_auto_confirm(a.id, 'auto') <> 'already_decided' or sim.review_referral(a.id, true, 'system') then
    raise exception 'FAIL: referral auto confirm: a repeat decided again';
  end if;
  insert into social.follow_events (follower_id, creator_id, action) values (pg_temp.u('0102'), pg_temp.u('0004'), 'followed');
  begin
    perform pg_temp.as_founder(format('select public.app_founder_review_referral(%s, true)', a.id));
    e := 'decided';
  exception when others then
    e := sqlerrm;
  end;
  if e <> 'not_found' or pg_temp.decisions('0102') <> 'approved@system'
     or (select count(*) from sim.points_ledger where source_key = 'referral:' || pg_temp.u('0102')) <> 1 then
    raise exception 'FAIL: referral auto confirm: not exactly once (%, %)', e, pg_temp.decisions('0102');
  end if;
  raise notice 'PASS: referral auto confirm: switched on by the founder (recorded), the first follow confirms the referral at once through the founder''s decision (approved, key review:<award>:system), 10 CP in the pool; a repeat, a second follow or the founder''s late approval decide nothing twice';
end $$;

-- ---------------------------------------------------------------------------
-- C. Each concern keeps the referral for the founder, with its reason.
\o /dev/null
insert into sim.integrity_flags (kind, member_id, other_id, day) values ('reciprocal_engagement', pg_temp.u('0104'), pg_temp.u('0004'), current_date);
insert into ops.enforcements (member_id, level, reason) values (pg_temp.u('0105'), 'suspension', 'spam');
-- Founder-related referrals with a concern: an integrity flag between the founder and the joiner.
insert into sim.integrity_flags (kind, member_id, other_id, day)
select 'reciprocal_engagement', pg_temp.u(n), pg_temp.u('0001'), current_date from unnest(array['0112', '0113']) n;
select pg_temp.follow(n) from unnest(array['0103', '0104', '0105', '0107', '0112', '0113']) n;
-- Paths the follow never takes (sim.capture checks these first): the award written directly, as sim.referral_award does.
select sim.referral_award(pg_temp.u('0004'), 'qualified_referral', 'referral:' || pg_temp.u(n), null) from unnest(array['0108', '0109', '0110']) n;
-- 0106 is, for this award only, the official account (the real one is put back at once; rolled back anyway).
create temp table rf_official as select user_id from social.official_account;
update social.official_account set user_id = pg_temp.u('0106') where id;
select sim.referral_award(pg_temp.u('0004'), 'qualified_referral', 'referral:' || pg_temp.u('0106'), null);
update social.official_account set user_id = (select user_id from rf_official) where id;
-- An award under earlier rules (100 points, not the consolidated award).
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
values (pg_temp.u('0004'), 'qualified_referral', 100, true, 'pending_review', 'gam2-v1', 'referral:' || pg_temp.u('0114'));
\o
do $$
declare
  want jsonb := '{"0103": ["self_referral"], "0104": ["integrity_flag"], "0105": ["suspended"], "0106": ["official_account"],
                  "0112": ["integrity_flag"], "0113": ["integrity_flag"], "0108": ["attribution_mismatch"], "0109": ["adult_unconfirmed"],
                  "0110": ["email_unconfirmed"], "0114": ["earlier_rules"]}';
  k text;
  q jsonb;
begin
  for k in select jsonb_object_keys(want) loop
    if pg_temp.ref(k) is null or sim.award_state((pg_temp.ref(k)).id) <> 'pending_review' or pg_temp.decisions(k) <> ''
       or to_jsonb(pg_temp.reasons(k)) is distinct from want -> k
       or (select detected_by from sim.referral_escalations where award_id = (pg_temp.ref(k)).id order by id desc limit 1) <> 'auto' then
      raise exception 'FAIL: referral auto confirm: joiner % was not kept for the founder with its reason: % % %', k,
        pg_temp.ref(k), pg_temp.decisions(k), pg_temp.reasons(k);
    end if;
  end loop;
  -- Documents not accepted (both sides owe a required version here).
  insert into ops.policy_requirements (document, version, set_by) values ('terms', '9.9-rftest', 'test');
  perform sim.referral_award(pg_temp.u('0004'), 'qualified_referral', 'referral:' || pg_temp.u('0111'), null);
  if pg_temp.reasons('0111') <> array['policies_not_accepted'] or sim.award_state((pg_temp.ref('0111')).id) <> 'pending_review' then
    raise exception 'FAIL: referral auto confirm: documents not accepted: %', pg_temp.reasons('0111');
  end if;
  delete from ops.policy_requirements where version = '9.9-rftest';
  -- The founder's queue says why each is waiting.
  q := pg_temp.as_founder('select json_agg(x) from public.app_founder_referral_queue() x');
  if (select x -> 'review_reasons' from jsonb_array_elements(q) x where (x ->> 'award_id')::bigint = (pg_temp.ref('0103')).id) <> '["self_referral"]'::jsonb
     or (select x -> 'review_reasons' from jsonb_array_elements(q) x where (x ->> 'award_id')::bigint = (pg_temp.ref('0101')).id) <> 'null'::jsonb
     or exists (select 1 from jsonb_array_elements(q) x where (x ->> 'award_id')::bigint = (pg_temp.ref('0102')).id)
     or (select x -> 'founder_related' from jsonb_array_elements(q) x where (x ->> 'award_id')::bigint = (pg_temp.ref('0112')).id) <> 'true'::jsonb
     or (select x -> 'founder_related' from jsonb_array_elements(q) x where (x ->> 'award_id')::bigint = (pg_temp.ref('0103')).id) <> 'false'::jsonb then
    raise exception 'FAIL: referral auto confirm: the founder''s queue: %', q;
  end if;
  -- Being the founder is no concern (D1): the founder's own referral with nothing flagged confirms like anyone's.
  if pg_temp.decisions('0107') <> 'approved@system' or not sim.referral_founder_related((pg_temp.ref('0107')).id)
     or exists (select 1 from sim.referral_escalations where award_id = (pg_temp.ref('0107')).id) then
    raise exception 'FAIL: referral auto confirm: the founder''s referral with nothing flagged did not confirm: %', pg_temp.decisions('0107');
  end if;
  raise notice 'PASS: referral auto confirm: the founder''s own referral with nothing flagged confirms like anyone''s; a shared mailbox, an integrity flag between the two, a suspension, the official account, no 18+ confirmation, an unconfirmed email, documents not accepted and earlier rules each keep the referral pending with its reason; the founder''s queue says why';
end $$;

-- ---------------------------------------------------------------------------
-- C2. The founder's conflict of interest (D1).
do $$
declare e text; r jsonb; a bigint := (pg_temp.ref('0112')).id;
begin
  begin
    perform pg_temp.as_founder(format('select public.app_founder_review_referral(%s, true)', a));
    e := 'approved';
  exception when others then e := sqlerrm;
  end;
  if e <> 'founder_conflict' or pg_temp.decisions('0112') <> '' or sim.award_state(a) <> 'pending_review' then
    raise exception 'FAIL: referral auto confirm: the founder approved a founder-related referral kept for review (%)', e;
  end if;
  begin
    perform ops.approve_founder_referral(a, 'founder', 'too short');
    e := 'approved';
  exception when others then e := sqlerrm;
  end;
  if e <> 'justification_required' or pg_temp.decisions('0112') <> '' then
    raise exception 'FAIL: referral auto confirm: approved without a written justification (%)', e;
  end if;
  begin
    perform ops.approve_founder_referral((pg_temp.ref('0103')).id, 'founder', 'rf test: a referral that does not involve the founder');
    e := 'approved';
  exception when others then e := sqlerrm;
  end;
  if e <> 'not_founder_related' or pg_temp.decisions('0103') <> '' then
    raise exception 'FAIL: referral auto confirm: the owner approval decided a referral not involving the founder (%)', e;
  end if;
  r := ops.approve_founder_referral(a, 'founder', 'rf test: the flag is a known household connection, checked by hand');
  if pg_temp.decisions('0112') <> 'approved@owner-founder' or sim.award_state(a) <> 'approved' or not sim.in_pool(a)
     or not exists (select 1 from sim.founder_referral_approvals f join sim.points_ledger d on d.id = f.decision_id
                    where f.award_id = a and f.actor = 'founder' and f.concerns = array['integrity_flag']
                      and f.justification like 'rf test: the flag is a known%' and d.reverses = a and d.status = 'approved')
     or (r ->> 'award_id')::bigint <> a then
    raise exception 'FAIL: referral auto confirm: the owner approval: % %', pg_temp.decisions('0112'), r;
  end if;
  begin
    perform ops.approve_founder_referral(a, 'founder', 'rf test: approving the same referral again');
    e := 'approved';
  exception when others then e := sqlerrm;
  end;
  if e <> 'not_found' or (select count(*) from sim.founder_referral_approvals where award_id = a) <> 1 then
    raise exception 'FAIL: referral auto confirm: the owner approval decided twice (%)', e;
  end if;
  raise notice 'PASS: referral auto confirm: a founder-related referral kept for review cannot be approved in the app (founder_conflict); only the owner approval with a written justification approves it, once, through the one decision, recorded with its concerns';
end $$;

-- ---------------------------------------------------------------------------
-- D. No cap: 30 joiners in a minute, all confirmed; the lockstep flag volume raises holds nothing.
\o /dev/null
select pg_temp.follow(n) from rf_joiners where n between '0201' and '0230';
select sim.integrity_scan();
select pg_temp.follow('0231');
\o
do $$
begin
  if (select count(*) from rf_joiners j where j.n between '0201' and '0231'
        and (pg_temp.ref(j.n)).points = 10 and pg_temp.decisions(j.n) = 'approved@system') <> 31 then
    raise exception 'FAIL: referral auto confirm: volume held or capped referrals: % of 31 confirmed',
      (select count(*) from rf_joiners j where j.n between '0201' and '0231' and pg_temp.decisions(j.n) = 'approved@system');
  end if;
  if not exists (select 1 from sim.integrity_flags where kind = 'referral_lockstep' and member_id = pg_temp.u('0004')) then
    raise exception 'FAIL: referral auto confirm: the test expected the lockstep flag';
  end if;
  raise notice 'PASS: referral auto confirm: no cap: 31 joiners through one referrer within a minute are all confirmed with 10 CP each, and the referral lockstep flag volume raises holds none';
end $$;

-- ---------------------------------------------------------------------------
-- E. The reconciliation of referrals already waiting.
\o /dev/null
select pg_temp.as_founder($q$select public.app_founder_set_switch('referral_auto_confirm', false, 'rf test: off for the backlog')$q$);
select pg_temp.follow(n) from unnest(array['0301', '0302', '0303', '0304', '0305']) n;
select pg_temp.as_founder(format('select public.app_founder_review_referral(%s, true)', (pg_temp.ref('0302')).id));
select ops.revoke_member_access(pg_temp.u('0303'), 'rf-test', 'removed');
insert into sim.award_holds (award_id, reason, placed_by) values ((pg_temp.ref('0304')).id, 'rf test hold', 'founder');
select ops.revoke_member_access(pg_temp.u('0005'), 'rf-test', 'removed');
\o
create temp table rf_before as select (select count(*) from sim.points_ledger) as ledger, (select count(*) from sim.referral_escalations) as esc;
do $$
declare e text; r1 jsonb; r2 jsonb; esc bigint; dec bigint;
begin
  begin
    perform ops.reconcile_referral_auto_confirm('founder', 'rf test: while off');
    e := 'ran';
  exception when others then e := sqlerrm;
  end;
  if e <> 'referral_auto_confirm_off' or (select count(*) from sim.points_ledger) <> (select ledger from rf_before)
     or (select count(*) from sim.referral_reconciliations) <> 0 then
    raise exception 'FAIL: referral auto confirm: the reconciliation ran with the switch off (%)', e;
  end if;
  perform pg_temp.as_founder($q$select public.app_founder_set_switch('referral_auto_confirm', true, 'rf test: on for the backlog')$q$);
  update sim.reward_settings set paused = true where id;
  begin
    perform ops.reconcile_referral_auto_confirm('founder', 'rf test: while paused');
    e := 'ran';
  exception when others then e := sqlerrm;
  end;
  update sim.reward_settings set paused = false where id;
  if e <> 'rewards_paused' or (select count(*) from sim.points_ledger) <> (select ledger from rf_before) then
    raise exception 'FAIL: referral auto confirm: the reconciliation ran while rewards were paused (%)', e;
  end if;

  r1 := ops.reconcile_referral_auto_confirm('founder', 'rf test: the backlog');
  -- Of this test's referrals: 0101 (waiting since A), 0106 (no longer the official account), 0111 (its documents
  -- concern has since cleared) and 0301 now confirmed; 0302 (the founder's) untouched; the rest
  -- kept with reasons. (Other tests' committed referrals may also be waiting here: they are left out of the counts.)
  if (select jsonb_agg(x order by x) from jsonb_array_elements(r1 -> 'confirmed_awards') x where x::bigint in (select (pg_temp.ref(n)).id from rf_joiners))
       <> (select jsonb_agg((pg_temp.ref(n)).id order by (pg_temp.ref(n)).id) from unnest(array['0101', '0106', '0111', '0301']) n)
     or pg_temp.decisions('0101') <> 'approved@system' or pg_temp.decisions('0301') <> 'approved@system'
     or pg_temp.decisions('0302') <> 'approved@' || pg_temp.u('0001')
     or pg_temp.reasons('0303') <> array['joiner_removed'] or pg_temp.reasons('0304') <> array['award_held']
     or pg_temp.reasons('0305') <> array['referrer_removed']
     or (select detected_by from sim.referral_escalations where award_id = (pg_temp.ref('0303')).id order by id desc limit 1) <> 'reconciliation'
     or (select count(*) from jsonb_array_elements(r1 -> 'kept_awards') x where x::bigint in (select (pg_temp.ref(n)).id from rf_joiners)) <> 11
     or (r1 -> 'kept_by_reason' ->> 'self_referral')::int < 1
     or (r1 -> 'founder_related' ->> 'kept_for_review')::int < 1
     or not ((r1 -> 'founder_related') ? 'confirmed')
     or (r1 ->> 'considered')::int <> (r1 ->> 'confirmed')::int + (r1 ->> 'kept_for_review')::int + (r1 ->> 'already_decided')::int
     or sim.award_state((pg_temp.ref('0303')).id) <> 'pending_review' then
    raise exception 'FAIL: referral auto confirm: the first reconciliation: %', r1;
  end if;
  esc := (select count(*) from sim.referral_escalations);
  dec := (select count(*) from sim.points_ledger where status in ('approved', 'rejected'));
  r2 := ops.reconcile_referral_auto_confirm('founder', 'rf test: the backlog again');
  if (r2 ->> 'confirmed')::int <> 0 or (r2 ->> 'kept_for_review')::int <> (r1 ->> 'kept_for_review')::int
     or (select count(*) from sim.referral_escalations) <> esc
     or (select count(*) from sim.points_ledger where status in ('approved', 'rejected')) <> dec then
    raise exception 'FAIL: referral auto confirm: a second run changed something: %', r2;
  end if;
  -- The founder still decides a kept one; the next run no longer sees it.
  perform pg_temp.as_founder(format('select public.app_founder_review_referral(%s, false)', (pg_temp.ref('0303')).id));
  if pg_temp.decisions('0303') <> 'rejected@' || pg_temp.u('0001')
     or (ops.reconcile_referral_auto_confirm('founder', 'rf test: third') ->> 'considered')::int <> (r2 ->> 'considered')::int - 1 then
    raise exception 'FAIL: referral auto confirm: the founder''s decision after a reconciliation';
  end if;
  if (select count(*) from sim.referral_reconciliations where actor = 'founder' and report ? 'confirmed_awards'
        and reason like 'rf test: %') <> 3 then
    raise exception 'FAIL: referral auto confirm: the runs are not recorded';
  end if;
  raise notice 'PASS: referral auto confirm: the reconciliation refuses while off or paused; confirms the referrals already waiting that qualify (those whose concern has cleared included), keeps the rest with reasons (joiner or referrer removed, a hold), never touches the founder''s decision; a second run confirms nothing and records nothing new; the founder still decides a kept one; every run is recorded';
end $$;

-- ---------------------------------------------------------------------------
-- F. The founder may decline a founder-related referral kept for review; at most one decision per award; off again.
do $$
begin
  perform pg_temp.as_founder(format('select public.app_founder_review_referral(%s, false)', (pg_temp.ref('0113')).id));
  if pg_temp.decisions('0113') <> 'rejected@' || pg_temp.u('0001') then
    raise exception 'FAIL: referral auto confirm: the founder could not decline a founder-related referral kept for review';
  end if;
  if exists (select 1 from sim.points_ledger d where d.status in ('approved', 'rejected') and d.reverses is not null
             group by d.reverses having count(*) > 1) then
    raise exception 'FAIL: referral auto confirm: an award was decided twice';
  end if;
  perform pg_temp.as_founder($q$select public.app_founder_set_switch('referral_auto_confirm', false, 'rf test: off again')$q$);
  perform pg_temp.follow('0401');
  if sim.award_state((pg_temp.ref('0401')).id) <> 'pending_review' or pg_temp.decisions('0401') <> ''
     or exists (select 1 from sim.referral_escalations where award_id = (pg_temp.ref('0401')).id) then
    raise exception 'FAIL: referral auto confirm: switched off, a referral was decided';
  end if;
  raise notice 'PASS: referral auto confirm: the founder declines a founder-related referral kept for review; every award has at most one decision; switched off again, a referral waits for the founder';
end $$;

rollback;
