# Turning on automatic referral confirmation (founder only)

The switch `referral_auto_confirm` is created **off** by migration `20270124300000`. Turning it on activates an economic rule, so only the founder does it. Nothing is paid in money: points stay simulated, and only the 10 CP referral award is affected.

## Before you start (all must be true)

1. **The release is on Production.** #261 is merged and `20270124300000` is applied. Step 1 of the owner session, `01-prechecks.sql`, shows `referral_auto_confirm_released` true.
2. **The Rewards Rules describe it.** The required Rewards Rules (1.4-interim, effective December 8, 2026) still say every qualified referral "is approved after a review". Publish the approved wording in `policy-drafts/REFERRAL-AUTO-CONFIRMATION.md` (its parts 1 and 2: sections 7 and 6; part 3, the video speed sentence, only once PTS-2 is on member Production) as the next Rewards Rules version, and **require it in the same sitting**, under rule 6 of `docs/RELEASE-GOVERNANCE.md`. Merge the in-app wording of its part 5 (three strings) in the same sitting. Turn the switch on only after `versions_match` is true for that version.
3. **Rewards are not paused:**
   ```sql
   select r.paused from sim.reward_settings r;
   ```
   Expected: false.

## 0. Preview what the switch would do (read only, SQL Editor)

Nothing changes. It lists the referrals waiting now and what the reconciliation in step 2 would do with each group:
```sql
with waiting as (
  select l.id from sim.points_ledger l
  where l.action = 'qualified_referral' and l.reverses is null and l.points > 0 and sim.award_state(l.id) = 'pending_review'
)
select count(*) as waiting,
       count(*) filter (where cardinality(sim.referral_auto_confirm_concerns(w.id)) = 0) as would_confirm,
       count(*) filter (where cardinality(sim.referral_auto_confirm_concerns(w.id)) > 0) as would_stay_for_review,
       coalesce((select jsonb_object_agg(x.reason, x.n) from (
                   select u.reason, count(*) as n from waiting w2
                   cross join lateral unnest(sim.referral_auto_confirm_concerns(w2.id)) u(reason) group by 1) x), '{}') as review_reasons
from waiting w;
```
Expected: `would_confirm` plus `would_stay_for_review` equals `waiting`. Read `review_reasons` before going on: each code is
one of the documented concerns (`earlier_rules`, `attribution_mismatch`, `self_referral`, `referrer_removed`,
`joiner_removed`, `email_unconfirmed`, `adult_unconfirmed`, `policies_not_accepted`, `suspended`, `official_account`,
`integrity_flag`, `award_held`). If a count looks wrong, stop here: nothing has changed.

## 1. Turn the switch on

In the app, signed in as the founder, go to **Control Center, Switches, Automatic referral confirmation**. Turn it on and give a reason, for example "Rewards Rules <version> published and required; activate automatic confirmation". The change and its reason are recorded in `ops.feature_switch_events`.

The SQL Editor can't do this step, because the switch function checks the signed-in founder.

Verify it in the SQL Editor:
```sql
select s.enabled, s.updated_at from ops.feature_switches s where s.feature = 'referral_auto_confirm';
select e.* from ops.feature_switch_events e where e.feature = 'referral_auto_confirm' order by e.id desc limit 1;
```
Expected: `enabled` true, and one event with your reason.

## 2. Confirm the referrals already waiting (once)

From now on, new qualified referrals confirm on their own. The ones already waiting need one reconciliation run (SQL Editor):
```sql
select pg_catalog.jsonb_pretty(ops.reconcile_referral_auto_confirm('founder', 'Activation: confirm qualified referrals waiting before the switch'));
```
Expected:
* It returns a report with `considered`, `confirmed`, `kept_for_review`, `kept_by_reason`, `already_decided`, `founder_related` and `run`.
* `confirmed` and `kept_for_review` match step 0's `would_confirm` and `would_stay_for_review` (allowing for referrals that qualified in between).
* `confirmed` plus `kept_for_review` equals the number of referrals that were waiting.
* Running it again confirms nothing twice.

It refuses and changes nothing in these cases:
* `referral_auto_confirm_off`: the switch is not on.
* `rewards_paused`: rewards are paused.

## 3. Referrals kept for review

They stay in **Referrals and rewards**, each with its reasons. You can confirm or decline them there as before.

The exception is a referral that involves you and was kept for review. You can decline it there, but approving it needs the owner approval with a written justification:
```sql
select ops.approve_founder_referral(<award id>, 'founder', '<why this referral is legitimate>');
```

To see the most recent kept-for-review reasons:
```sql
select e.award_id, e.reasons, e.created_at from sim.referral_escalations e order by e.id desc limit 20;
```

## Turning it off

In Control Center, Switches, turn **Automatic referral confirmation** off and give a reason. Referrals then wait for you exactly as before. Nothing that was already confirmed is reversed. To stop all rewards at once, use the existing emergency pause.
