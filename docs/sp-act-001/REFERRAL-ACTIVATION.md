# Turning on automatic referral confirmation (founder only)

The switch `referral_auto_confirm` is created **off** by migration `20270124300000`. Turning it on activates an economic rule, so only the founder does it. Nothing is paid in money: points stay simulated, and only the 10 CP referral award is affected.

## Before you start (all must be true)

1. **The release is on Production.** #261 is merged and `20270124300000` is applied. Step 1 of the owner session, `01-prechecks.sql`, shows `referral_auto_confirm_released` true.
2. **The Rewards Rules describe it.** The required Rewards Rules still say every qualified referral "is approved after a review" (1.3-interim, and 1.4-interim from December 8). Publish the approved wording in `policy-drafts/REFERRAL-AUTO-CONFIRMATION.md` (sections 7 and 6, plus the three in-app strings listed there) as the next Rewards Rules version, and **require it in the same sitting**, under rule 6 of `docs/RELEASE-GOVERNANCE.md`. Turn the switch on only after `versions_match` is true for that version.
3. **Rewards are not paused:**
   ```sql
   select r.paused from sim.reward_settings r;
   ```
   Expected: false.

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
