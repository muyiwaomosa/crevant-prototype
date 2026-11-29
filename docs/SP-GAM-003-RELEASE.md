# SP-GAM-003 Production release: the Connection Economy

Status: **economic parameters approved (Nov 29); staging rehearsed; Production
preflight run.** Nothing has been applied to member Production
(`brfdqkondnnzsguailcc`). The consolidated execution checklist is section 9.

Scope: the approved SP-GAM-003 capabilities, released as one controlled
change:
* the held migrations 20261230000000 (the Connection Economy) and
  20261231000000 (the Discover corrections);
* a small guard, 20261231100000, that closes the one conflict this
  preparation found (item 6);
* the Rewards Rules 1.1 publication;
* turning on the unified economy.

Still not authorized: real payments, historical points conversion, increased
registration limits, and formal pilot commencement. The pilot measurement
baseline stays unset. The member UI is already live (PR #180), and it wakes up
when the database functions appear.

## 1. Release-critical checks

| Check | Result |
|---|---|
| Unit, type and build (PR #180, merged as `0ba44b1`) | Passed; not repeated |
| Browser journeys, the four stakeholder journeys, recovery exercise (PR #180) | Passed; not repeated |
| Database suite with the new tests 420 (hidden content) and 425 (qualification basis) | Passed locally; CI runs it again on the release PR |
| Member Production deploy simulation (`members-workflow-test.sh`) with the new release lists | 86 passed |
| Rollback of the new guard (`rollback-qualification-basis-guard-test.sh`) | 14 passed; the chain runs newest first in CI |
| Release lists (`members-workflows.test.mjs` and all script tests) | 303 passed; guard tests 154 passed |
| History preservation (`release-preservation-test.sh`, below) | Passed |
| Release PR #181 CI | All six checks green |
| Staging rehearsal (Nov 29): the three migrations | Verified by the founder: every value as expected |
| Policy re-acceptance (20261231200000): test 430, check 049, all staging checks, rollback test, app tests | Passed: 430 passed; rollback 13 passed; app 1,130 passed |
| Member Production deploy simulation with all four release migrations | 87 passed |

Still to run: the re-acceptance PR's CI (automatic), and the final staging
rehearsal (section 9, steps 2 to 6).

## 2. Historical points, qualifications, allocations and audit records are preserved

* **Proof on realistic history.** `scripts/db/release-preservation-test.sh`
  builds the database as it was before the release and fills it with history
  by running the pre-release local test suite: 132 ledger entries in every
  state, settlements and allocations, qualifications and decisions, holds,
  corrections, governance and audit trails. It then fingerprints every table
  in the rewards and operations schemas, applies the release, and
  fingerprints them again.
  * Result: all 75 earlier tables keep exactly the same rows.
  * Earlier ledger entries have `economy = false` and `clique = false`, and
    earlier qualifications keep `basis = goals`.
  * The economy stays off and gam2-v1 is active.
* **The same proof on member Production.** `scripts/db/release-snapshot.sql`
  (read only) is run just before and just after the apply (section 9,
  steps 8 and 13). Every earlier table must show the same row count and fingerprint.
* **Nothing is converted.** Earlier points keep their rule version (`d6-v1`),
  values and states. Legacy reward-eligible referral points keep their own
  review and settlement states.

## 3. The final points schedule (gam2-v1)

| Activity | General | Clique (×5, after 24 hours) | Rewarded a day |
|---|---|---|---|
| Like | **0** | – | (not applicable) |
| Original post (publishing) | **0** | – | (not applicable) |
| Save | 2 | 10 | 5 |
| Meaningful comment | 3 | 15 | 5 |
| Video completion (90%, at least 10 seconds) | 3 | 15 | 5 |
| Repost | 5 | 25 | 3 |
| Verified external share | 5 | 25 | 3 |
| Qualified referral (pending review) | 20 | – | 2 |

Limits:
* 200 CP a day in all, and 100 CP a day from one creator's content;
* 7 days for repeated comment text;
* qualification at 2,500 CP, not counting held points, plus founder review.

`scripts/db/release-verify.sql` checks every value on member Production after
the apply.

**Approved by the founder (Nov 29):**
* 100 CP a day per creator;
* the 10-second video minimum;
* the 7-day window for repeated comments;
* the single 20 CP qualified referral award, with the 100 CP referral award
  retired prospectively;
* the qualification guard 20261231100000;
* Rewards Rules 1.1 effective on the actual activation date.

## 4. Rewards Rules 1.1 and member acceptance

* **The final text** is on the branch `claude/sp-gam-003-rules-1-1`, as
  `docs/policies/interim-1.0/REWARDS-RULES.md`, version `1.1-interim`. Its
  effective date is the activation day: I set it just before the merge. The
  v1.0 text is kept in `archive/REWARDS-RULES-1.0-interim.md`.
* **New members** accept 1.1 at registration once the database requires it.
* **Existing members accept in the app (20261231200000).** The Production
  preflight (Nov 29) found external members who accepted only Rewards Rules
  1.0-interim. Terms section 14 promises they accept a material change before
  they continue, so the release adds that step:
  * once 1.1 is required, a member whose accepted versions differ sees
    **Updated Splitpost policies** before anything else in the app;
  * the page links the document, lists "What changed in version 1.1", and
    offers **Accept and continue**, or signing out, or deleting the account
    from account settings;
  * the acceptance is recorded in `ops.policy_acceptances` with source
    `in_app`, the wording version `reaccept-v1` and the time. Records are
    never edited;
  * the server accepts only exactly the required versions. If the app and the
    database disagree (during the minutes between publishing and requiring),
    the page asks the member to reload, and records nothing.
* **Evidence:**
  * `supabase/tests-local/430_policy_reacceptance.sql`;
  * check `049`;
  * staging rollback and its test (13 passed);
  * five app tests.
* **The privacy notice** needs no change while `profile_scores` stays off.

## 5. One controlled release

The database release, the policy transition, turning off the legacy
progression switch and the economy activation run as one sequence, in one
sitting, in the order of section 9. Rewards Rules 1.0 promises that changes
are published before they take effect, so Rules 1.1 is published first. Then
come, in order:
1. the apply;
2. requiring 1.1, which existing members then accept in the app;
3. turning `progression` off;
4. turning the unified economy on.

## 6. The earlier qualification framework and the 2,500 CP threshold

**Conflict found and closed.** Before this guard, the earlier SP-PRG-001 goals
framework could unlock unified-economy supporter rewards below 2,500 CP, in
two ways:
* every unlocking path read a release state (`sim.qualification_status`,
  through `sim.released`) that counted any supporter qualification, including
  one recorded under the goals framework;
* with the `progression` switch on, members could still create new goals-based
  supporter qualifications.

Migration **20261231100000** fixes both:
* while the unified economy is on, only a qualification with basis
  `connection_score` (2,500 CP and founder approval) counts for supporter
  rewards;
* the goals framework records no new supporter qualification;
* creator earnings keep the goals framework, as Rules 1.1 says;
* earlier records are untouched and count again if the economy is switched
  off.

Evidence:
* `supabase/tests-local/425_qualification_basis_guard.sql` reproduces the
  conflict without the guard ("a goals qualification still qualifies
  supporter rewards") and passes with it;
* the staging and member check `048` runs after the apply;
* staging rollback script and test.

The Production preflight (Nov 29) found no goals-based supporter
qualification. It found `progression` **on**, and the release turns it off
(section 9), so members no longer see the earlier supporter goals.

### How creators qualify for creator earnings with `progression` off

Creators qualify with the five creator goals in Rules 1.1, section 6:
* the goals are recorded as met by `sim.check_qualification`;
* the founder then approves in the Control Center (Insights, the Goals panel);
* the review queue and decisions work whatever the switch.

Only the automatic check ran while the switch was on, and that would leave a
dead end once it's off. So the founder runs this check before each review,
and at least before each month close (it records "Under review" only for
creators who meet every goal, in good standing):

```sql
select p.username, sim.check_qualification(a.user_id, 'creator') as goals_met
from ops.member_access a join public.profiles p on p.id = a.user_id
where a.status = 'active' and a.cohort <> 'tester';
```

Advertising is off during early access, so creator shares stay zero and
nothing waits on this meanwhile. Creators seeing their own goal progress in
the app with the switch off is an outstanding deliverable (section 11).

## 7. Moderator-hidden content never reaches Discovery

* Hiding a post sets `deleted_at` together with `hidden_at`. Every Discovery
  path (For you, Topics, post search, people search by post topic) requires
  `deleted_at is null`.
* Every unhide path clears both columns, and members can't update posts
  directly.
* `supabase/tests-local/420_discovery_hidden_content.sql` hides posts through
  the real report and moderator functions. It checks that they leave For you,
  Topics, post search and people search, and that the creator's other live
  post stays.
* **Low, deferred.** The database constraint allows a hidden post with no
  `deleted_at`, because a check constraint accepts null. Only direct owner SQL
  could write that, and a test fixture does. Tightening the constraint is a
  hardening item for a later release.

## 8. Emergency disable and rollback

Every level keeps member records and legitimate earnings. Each statement runs
in the member Production SQL Editor and is recorded. They're listed mildest
first.

| Level | When | What it does | Statement |
|---|---|---|---|
| 1. Hold | One award or one member looks wrong | The award stays in the score, out of qualification and settlement, until released | Control Center holds, or `app_founder_hold_award` |
| 2. Economy off | The unified economy itself misbehaves | New awards become recognition only. CP already earned keeps its economy flag, pool place and score, and stays locked. Goals-based qualifications count again (none exist on member Production) | `select ops.set_economy_setting('founder', 'unified_economy', false, '<reason>');` |
| 3. Pause points | Points are being farmed, or the schedule misbehaves | No new points for anyone; actions still happen. Resuming awards again from then on | `update sim.reward_settings set paused = true, updated_at = now(), updated_by = 'owner:<reason>' where id;` (resume with `false`) |
| 4. No month close | Settlement is in doubt | Settlement happens only when the founder closes a month; nothing settles automatically | Don't run the close |
| 5. App rollback | The member UI misbehaves | Vercel, `splitpost-app`, Deployments: promote the previous deployment. The database functions are additive | Vercel dashboard |
| 6. Policy requirement | Registration must stop requiring 1.1 | New sign-ups accept 1.0 again; recorded; every acceptance kept | `select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.0-interim', '<reason>');` (with the v1.0 text restored in the app) |

**What isn't used on member Production:**
* The staging rollback scripts are staging only. Once anything is recorded
  under gam2-v1, they refuse anyway.
* A backup restore loses member records, so it's for catastrophic corruption
  only, with the deletion-register reconciliation (`docs/RECOVERY.md`).

Everything else is fixed forward. Levels 2 and 3 were rehearsed locally: an
award earned under the economy kept its flag and pool place after the switch
went off, a paused award wrote nothing, and resuming awarded again.

## 9. Consolidated execution checklist

Links:
* Actions:
  * [Deploy database to staging](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-staging.yml)
  * [Deploy database to member Production](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-members-production.yml)
* SQL Editor:
  * [staging](https://supabase.com/dashboard/project/kpudeppgokpjhvaqrprn/sql/new)
  * [member Production](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/sql/new)
* [Member Production backups](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/backups/scheduled)
* [Vercel `splitpost-app` deployments](https://vercel.com/crevant/splitpost-app/deployments)

**Done (Nov 29):**
* release PR #181 merged;
* staging rehearsal of 20261230000000, 20261231000000 and 20261231100000,
  verified;
* Production preflight run;
* economic parameters approved.

**A. Final staging rehearsal**

1. **Merge the re-acceptance PR.** It contains 20261231200000, the
   in-app step and these guides. It changes nothing for members until a later
   version is required.
2. **Staging apply.** Run Deploy database to staging on `main`, with mode
   `apply` and `kpudeppgokpjhvaqrprn`, and approve the environment. Expected:
   20261231200000 applied, and check 049 passes.
3. **Staging app with Rules 1.1.** I point the `staging` branch at `main`
   plus the Rules 1.1 commit. Rules 1.1 reaches only the staging app;
   app.splitpost.ca is unchanged. Check the staging build tag I give you.
4. **Require 1.1 on staging.** In the staging SQL Editor:
   ```sql
   select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.1-interim', 'SP-GAM-003 staging rehearsal: Rewards Rules 1.1');
   ```
5. **Progression off on staging.** In the Control Center, under Switches, turn
   Progression off with a reason.
6. **Staging acceptance.** Sign in as an existing staging test member. Expect
   **Updated Splitpost policies** with Rewards Rules 1.1 and "What changed".
   * Accept, and the app opens.
   * Sign in again, and the step doesn't return.
   * Run `scripts/db/release-verify.sql`: every row equals expected, except
     the held-migrations row, which shows 5 on staging.

**B. Production, in one sitting, in a quiet hour**

7. **Backup.** Confirm a daily backup from the last 24 hours, and note its
   time.
8. **Snapshot before.** Run `scripts/db/release-snapshot.sql` and send me the
   result. Re-run `scripts/db/release-preflight.sql` too if more than a day
   has passed since Nov 29.
9. **Email templates.** These have been outstanding since activation:
   * Confirm signup: `{{ .SiteURL }}/auth/confirm#token_hash={{ .TokenHash }}&type=email`
   * Reset password: the same with `type=recovery`
10. **Publish Rules 1.1.** I set the effective date to today; you open the
    Rules 1.1 pull request (link in my message) and merge it once CI is
    green.
    * Check the app.splitpost.ca build tag.
    * Check that `/rewards-rules` shows `1.1-interim`.
    * Until step 14, new sign-ups are refused ("Please accept the current
      Splitpost terms and policies"), because the app offers 1.1 and the
      database still requires 1.0. Go straight on.
11. **Plan.** Run Deploy database to member Production with:
    * mode `plan`;
    * expected commit: the full `main` SHA I give you;
    * `brfdqkondnnzsguailcc`.

    Expected:
    * pending exactly 20261230000000, 20261231000000, 20261231100000 and
      20261231200000;
    * held 20261223000000 to 20261227000000.
12. **Apply.** The same, with mode `apply`, the phrase
    `APPLY TO MEMBER PRODUCTION` and "backup confirmed" ticked. Expected:
    * the four migrations applied;
    * checks 046 to 049 pass.
13. **Snapshot after and verify.** Run `scripts/db/release-snapshot.sql` and
    send me the result; every earlier table must match step 8. Then run
    `scripts/db/release-verify.sql`. At this point, every row equals expected
    except two: `progression` still shows on, and the economy shows false.
14. **Require Rules 1.1 for new and existing members.**
    ```sql
    select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.1-interim', 'SP-GAM-003: Rewards Rules 1.1 published');
    ```
    Registration works again with 1.1. Each existing member sees the
    acceptance step on their next visit.
15. **Progression off.** In the Control Center, under Switches, turn
    Progression off. Reason: "SP-GAM-003: supporters qualify by Connection
    Score; creator goals are reviewed by the founder".
16. **Turn on the unified economy.**
    ```sql
    select ops.set_economy_setting('founder', 'unified_economy', true, 'SP-GAM-003 controlled Production testing authorized');
    ```
    Run `scripts/db/release-verify.sql` once more: every row now equals
    expected, with the economy `true` and `progression` off.

**C. Accept and record**

17. Work through section 10 with your two test accounts.
18. Before your first creator review, run the creator check (section 6).
19. I record the release, your decisions and the evidence in
    `docs/LEGAL-GOVERNANCE.md` and `docs/MEMBER-PRODUCTION.md`, in a reviewed
    PR.

If anything from step 11 on differs from what's expected, stop and send it to
me. Steps 14 to 16 are each one recorded change, and section 8 gives the way
back. For step 14, the way back is requiring 1.0 again, with the v1.0 text
restored in the app.

## 10. Production acceptance checklist

Use your two test accounts, A and B. B doesn't follow A, and A's posts are in
B's interests.

| # | Check | Expected |
|---|---|---|
| P1 | app.splitpost.ca build tag; `/rewards-rules` | The merge commit; Version 1.1-interim |
| P2 | Sign in as a test account that accepted 1.0 | "Updated Splitpost policies": Rewards Rules 1.1 and what changed. Accept and continue opens the app; it doesn't return |
| P3 | `select user_id, document, version, source, wording_version from ops.policy_acceptances where source = 'in_app';` | One row per member who accepted: rewards, 1.1-interim, in_app, reaccept-v1 |
| P4 | Home and My Split with `progression` off | No supporter goals and no "counts toward your supporter goals" |
| P5 | B likes A's post | The like counts; no points and no feedback |
| P6 | B saves, comments (20+ characters) and reposts A's posts | +2, +3, +5, each confirmed; Home card "today" goes up by 10 |
| P7 | B shares a post: the click | "Sharing earns no points by itself" |
| P8 | A opens B's shared link while signed in and saves the post | B earns +5 once |
| P9 | B watches a video of A's that's longer than 10 seconds, all the way through, on screen | +3 once; skipping to the end earns nothing |
| P10 | B saves six posts in a day | The sixth saves, and says the daily limit is reached |
| P11 | B's My Split | One currency: score, today and this month; locked, unlocked and on hold; 2,500 target; Ways to Earn without Like; every amount Simulated |
| P12 | Control Center: overview, reconciliation, Goals panel | They load; each earlier member's history is unchanged; the review queue shows |
| P13 | Hold one of B's awards, then release it | Held: still in B's score, on hold, out of the 2,500 count. Released: back |
| P14 | A moderator hides one of A's posts | It leaves B's For you, Topics and search |
| P15 | A new registration (if you invite one) | The form links Rewards Rules 1.1; `ops.policy_acceptances` records `rewards 1.1-interim`, `registration` |
| P16 | Nothing says payment, cash or withdrawal | True everywhere |

## 11. Outstanding deliverables after activation

These are approved requirements, kept out of the initial activation by
decision:
* **Member-visible Connection Scores (`profile_scores`).** Off for the
  initial activation, and still an approved product requirement. Its
  privacy-reviewed activation needs:
  * a Member Privacy Notice update (other members see a score and level);
  * the founder's decision on whether members can hide their own score;
  * a Rewards Rules mention.

  See `docs/CONNECTION-SCORE-PRIVACY.md`.
* **Creator goal progress in the app with `progression` off.** Creators read
  their goals in Rules 1.1, and the founder's check records them. In-app
  progress is due before creator revenue starts.
* **Discovery evaluation** with a larger population of creators and
  categorized content, during early access (founder decision).
* **Hidden-post constraint hardening** (section 7).
