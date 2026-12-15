-- TEST ONLY (throwaway local database; never Staging or Production). SP-UX-002 v1.3 S7 Community Champions
-- evidence seed, run by scripts/db/champions-evidence.sh after supabase/tests-local/005 and 006 (which open the
-- launch gate and record test adult confirmations in the throwaway database).
--
-- Synthetic test members only, every display name clearly fake ("Test Champion 01" ...). Committed (not rolled
-- back) so the browser evidence (scripts/e2e/champions-evidence.sh) can read the same database afterwards.
--
--   01 Test Founder (team account: never counted)     11..20 Test Champion 01..10 (opted in; 17 is the viewer)
--   31 Test No Preference (no preference row)          32 Test Opted Out (preference false)
--   33 Test Held Week (opted in; this week far above their median week: held for founder review)
--
-- champions_evidence.plan records every counted entry (what each period must total), so the checks compare the
-- ranking with an independent sum rather than with the totals table.
\set ON_ERROR_STOP on

create schema champions_evidence;
revoke all on schema champions_evidence from public, anon, authenticated;
create table champions_evidence.plan (member_id uuid not null, points bigint not null, at timestamptz not null);

create function champions_evidence.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000ce000' || n)::uuid $$;

-- One loyalty entry (an award and its ledger row); returns the ledger id. Counted ones go in the plan.
create function champions_evidence.loy(m text, p_component text, p_status text, p_points int, at timestamptz) returns bigint language plpgsql as $$
declare a bigint; l bigint;
begin
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, qualified_at, outcome, reason, base_points, bonus_points,
                                  config_version, integrity_class, review_due_at)
  values (champions_evidence.u(m), gen_random_uuid(), gen_random_uuid(), at,
          case when p_status = 'pending_review' then 'pending_review' else 'issued' end,
          case when p_status = 'pending_review' then 'pending_review' end, p_points, 0, 'loyalty-eb2',
          case when p_status = 'pending_review' then 'suspicious' else 'legitimate_high_volume' end,
          case when p_status = 'pending_review' then at + interval '7 days' end)
  returning id into a;
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
  values (champions_evidence.u(m), a, p_component, p_status, p_points, 'loyalty-eb2', 'loyalty:evidence:' || gen_random_uuid(), at)
  returning id into l;
  if p_status = 'recognized' then
    insert into champions_evidence.plan values (champions_evidence.u(m), p_points, at);
  end if;
  return l;
end $$;
create function champions_evidence.pts(m text, p_action text, p_points int, p_status text, p_economy boolean, at timestamptz) returns void language plpgsql as $$
begin
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy, created_at)
  values (champions_evidence.u(m), p_action, p_points, p_action = 'qualified_referral', p_status, 'gam2-v1', 'evidence:' || gen_random_uuid(), p_economy, at);
  -- Counted only under the current rules: economy referral rows, and issued feedback recognition.
  if p_status = 'recognized' and (p_economy or p_action = 'feedback_recognition') then
    insert into champions_evidence.plan values (champions_evidence.u(m), p_points, at);
  end if;
end $$;

-- Accounts (created the way sign-up creates them).
grant usage on schema champions_evidence to supabase_auth_admin;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select champions_evidence.u(n), 'champions-evidence-' || n || '@example.test', now() - interval '300 days', '{}'
from unnest(array['01', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '31', '32', '33']) n;
reset role;
revoke usage on schema champions_evidence from supabase_auth_admin;
update public.profiles p
set username = 'test_champion_' || right(p.id::text, 2),
    display_name = case right(p.id::text, 2)
                     when '01' then 'Test Founder' when '31' then 'Test No Preference' when '32' then 'Test Opted Out'
                     when '33' then 'Test Held Week'
                     else 'Test Champion ' || lpad((right(p.id::text, 2)::int - 10)::text, 2, '0') end
where p.id in (select champions_evidence.u(n) from unnest(array['01', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '31', '32', '33']) n);
update ops.member_launch_settings set founder_user_id = champions_evidence.u('01') where id;
select ops.grant_member_access(champions_evidence.u('01'), 'founder', 'champions-evidence');
select ops.grant_member_access(champions_evidence.u(n), 'fan', 'champions-evidence')
from unnest(array['11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '31', '32', '33']) n;
select ops.set_policy_requirements(c, null, null, null, null, 'champions evidence: none required') from unnest(array['fan', 'founder']) c;

-- Points. Champions 01..10: this week (W), the week before (P; also this month when it is the same month) and
-- 45 days ago (O; all-time only). Two earlier weeks each, so the fraud hold (needs 3) never applies to them.
do $$
declare
  w int[] := array[240, 210, 190, 160, 150, 130, 120, 90, 70, 40];
  p int[] := array[10, 60, 20, 150, 0, 90, 35, 200, 50, 120];
  o int[] := array[50, 300, 100, 20, 400, 10, 250, 60, 500, 30];
  k int;
  m text;
begin
  for k in 1 .. 10 loop
    m := (10 + k)::text;
    perform champions_evidence.loy(m, 'base', 'recognized', w[k], now() - interval '1 minute');
    if p[k] > 0 then perform champions_evidence.loy(m, 'base', 'recognized', p[k], now() - interval '8 days'); end if;
    perform champions_evidence.loy(m, 'base', 'recognized', o[k], now() - interval '45 days');
  end loop;
  -- Other counted categories: a Boost bonus (Champion 03), issued feedback recognition (Champion 06), an
  -- own-audience referral under the current rules (Champion 09).
  perform champions_evidence.loy('13', 'bonus', 'recognized', 30, now() - interval '2 minutes');
  perform champions_evidence.pts('16', 'feedback_recognition', 50, 'recognized', false, now() - interval '2 minutes');
  perform champions_evidence.pts('19', 'own_audience_referral', 20, 'recognized', true, now() - interval '2 minutes');
  -- Never counted: pending review, an earlier-rule referral (economy false).
  perform champions_evidence.loy('11', 'base', 'pending_review', 500, now() - interval '3 minutes');
  perform champions_evidence.pts('12', 'qualified_referral', 300, 'recognized', false, now() - interval '3 minutes');
  -- Not shown: a team account, a member with no preference row, a member who chose not to be shown (all above everyone).
  perform champions_evidence.loy('01', 'base', 'recognized', 777, now() - interval '1 minute');
  perform champions_evidence.loy('31', 'base', 'recognized', 999, now() - interval '1 minute');
  perform champions_evidence.loy('32', 'base', 'recognized', 888, now() - interval '1 minute');
  -- Held week: 8 a week for four weeks, then 400 this week (above 3 x the median of 8).
  perform champions_evidence.loy('33', 'base', 'recognized', 8, now() - make_interval(days => 7 * g)) from generate_series(1, 4) g;
  perform champions_evidence.loy('33', 'base', 'recognized', 400, now() - interval '1 minute');
end $$;
-- The team account's points never count.
delete from champions_evidence.plan where member_id = champions_evidence.u('01');

-- Switches on (this throwaway database only); launched 120 days ago so all-time differs from this month.
update ops.feature_switches set enabled = true where feature in ('community_champions', 'feedback_recognition');
update sim.champions_settings set launched_on = (now() at time zone 'America/Toronto')::date - 120 where id;

-- Preferences, through the member's own function: champions 01..10 and Held Week opt in; Opted Out says no.
create function champions_evidence.as_member(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', champions_evidence.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return r;
end $$;
select champions_evidence.as_member(n, 'select public.app_champions_set_show(true)')
from unnest(array['11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '33']) n;
select champions_evidence.as_member('32', 'select public.app_champions_set_show(false)');

-- The nightly refresh.
select sim.champions_refresh();
