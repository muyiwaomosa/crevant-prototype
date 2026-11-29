# SP-GAM-003 Production release: the Connection Economy

Status: **prepared, awaiting the founder's execution authorization.** Nothing
here has been applied to member Production (`brfdqkondnnzsguailcc`).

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

Still to run: the release PR's CI (automatic), and the staging rehearsal in
step 2 of the checklist.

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
  (read only) is run just before and just after the apply (checklist steps 6
  and 11). Every earlier table must show the same row count and fingerprint.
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
the apply. These defaults were labelled "pending founder approval" in the
SP-GAM-003 report (decision D4). The execution authorization approves them:
* 100 CP per creator a day;
* the 10-second video minimum;
* the 7-day comment window.

## 4. Rewards Rules 1.1 and member acceptance

* **The final text** is on the branch `claude/sp-gam-003-rules-1-1`, as
  `docs/policies/interim-1.0/REWARDS-RULES.md`, version `1.1-interim`. It
  replaces v1.0's text in the app. The v1.0 text is kept in
  `docs/policies/interim-1.0/archive/REWARDS-RULES-1.0-interim.md`, because
  earlier acceptances stay tied to it. Compared with the draft:
  * the proposal markers are removed;
  * the profile-score paragraph is removed (`profile_scores` stays off);
  * "What changed in version 1.1" is added;
  * v1.0's unchanged sections are kept word for word, including the creator
    goals, Support Intent and the end of early access.
* **The effective date** is set to the release day just before the merge
  (checklist step 8).
* **New members** accept 1.1 at registration once the database requires it
  (step 13). The acceptance is recorded in `ops.policy_acceptances`.
* **Existing members.** Terms section 14 promises that a material change is
  accepted before the member continues. The app records acceptance only at
  registration, and asking existing members to accept again isn't built. So:
  * the release runs **before real members are invited**;
  * the preflight lists every active member other than the founder and
    testers;
  * if it lists anyone who isn't your own test account, stop, because
    re-acceptance needs a decision and a small change.
* **The privacy notice** already covers video completion, activity records
  used to calculate points and keep Splitpost safe, the points ledger and
  holds. No change is needed while `profile_scores` stays off.

## 5. One controlled release

The database release, the policy transition and the economy activation run as
one sequence, in one session, in the order of section 9. Rewards Rules 1.0
promises that changes are published before they take effect, so Rules 1.1 is
published first (step 8). The schedule changes next (step 10), then 1.1 is
required at registration (step 13), and then the unified economy is turned on
(step 14).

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

The preflight also confirms that member Production has no goals-based
supporter qualification and that `progression` is off.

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

## 9. Sequential deployment checklist (founder)

Links:
* Actions:
  * [Deploy database to staging](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-staging.yml)
  * [Deploy database to member Production](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-members-production.yml)
* SQL Editor:
  * [staging](https://supabase.com/dashboard/project/kpudeppgokpjhvaqrprn/sql/new)
  * [member Production](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/sql/new)
* [Member Production backups](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/backups/scheduled)
* [Vercel `splitpost-app` deployments](https://vercel.com/crevant/splitpost-app/deployments)

Do steps 6 to 14 in one sitting, in a quiet hour.

**A. Authorize and rehearse**

1. **Authorize.** Reply with your execution authorization. It covers:
   * the D4 defaults (section 3);
   * D6: referral 20 CP, and the legacy 100 retired when the economy goes on;
   * keeping `profile_scores` and `progression` off;
   * the effective date for Rules 1.1.
2. **Merge the release PR** (database, guard, tests, these guides), once CI is
   green. It changes nothing for members, and nothing reaches member
   Production until step 10.
3. **Staging rehearsal.** Run Deploy database to staging, on `main`, with
   mode `apply` and `kpudeppgokpjhvaqrprn`, and approve the environment.
   * Expected: 20261230000000, 20261231000000 and 20261231100000 applied, and
     checks 046, 047 and 048 pass.
   * Then, in the staging SQL Editor, run `scripts/db/release-verify.sql`.
     Every row's value must equal expected; the held-migrations row will show
     5 on staging, which is fine.

**B. Preflight (member Production, read only)**

4. **Backup.** Open member Production backups and confirm a daily backup from
   the last 24 hours. Note its time.
5. **Preflight.** Run `scripts/db/release-preflight.sql` in the member
   Production SQL Editor and send me the result.
   * Go only if every row's value equals expected.
   * "members to notify" must show none, or only your own test accounts.
6. **Snapshot before.** Run `scripts/db/release-snapshot.sql` and send me the
   result. Keep a copy.

**C. Release (one sitting)**

7. **Email templates.** These have been outstanding since activation, and
   registration links need them:
   * Confirm signup: `{{ .SiteURL }}/auth/confirm#token_hash={{ .TokenHash }}&type=email`
   * Reset password: the same with `type=recovery`
8. **Publish Rules 1.1.** I set the effective date to today, and you open and
   merge the Rules 1.1 pull request (link in my message) once CI is green.
   * Check the build tag on app.splitpost.ca: View Source, `splitpost-commit`
     equals the merge commit.
   * Check that `/rewards-rules` shows Version `1.1-interim`.
9. **Plan.** Run Deploy database to member Production with:
   * mode `plan`;
   * expected commit: the full SHA of `main` that I give you;
   * `brfdqkondnnzsguailcc`.

   Expected:
   * pending exactly 20261230000000, 20261231000000 and 20261231100000;
   * held 20261223000000 to 20261227000000.
10. **Apply.** The same, with mode `apply`, the phrase
    `APPLY TO MEMBER PRODUCTION` and "backup confirmed" ticked. Expected:
    * the three migrations applied;
    * checks 046, 047 and 048 pass;
    * the held ones reported as held.
11. **Snapshot after.** Run `scripts/db/release-snapshot.sql` again and send
    me the result. I compare it with step 6: every earlier table must match.
12. **Verify.** Run `scripts/db/release-verify.sql`. Every row's value must
    equal expected; the economy row is `false` at this point.
13. **Require Rules 1.1 for new members.**
    ```sql
    select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.1-interim', 'SP-GAM-003: Rewards Rules 1.1 published');
    ```
    Expected: `{"terms": "1.0-interim", "privacy": "1.0-interim", "rewards": "1.1-interim", "standards": "1.0-interim"}`.
14. **Turn on the unified economy.**
    ```sql
    select ops.set_economy_setting('founder', 'unified_economy', true, 'SP-GAM-003 controlled Production testing authorized');
    ```
    Then run `scripts/db/release-verify.sql` once more: the economy row now
    shows `true`.

**D. Accept**

15. Work through the Production acceptance checklist (section 10) with your
    two test accounts, and send me anything that differs.
16. I record the release, your decisions and the evidence in
    `docs/LEGAL-GOVERNANCE.md` and `docs/MEMBER-PRODUCTION.md`, in a reviewed
    PR.

If anything at step 9 or later differs from what's expected, stop and send it
to me. Steps 13 and 14 are each one recorded statement, and section 8 gives
the way back.

## 10. Production acceptance checklist

Use your two test accounts, A and B. B doesn't follow A, and A's posts are in
B's interests.

| # | Check | Expected |
|---|---|---|
| P1 | app.splitpost.ca build tag; `/rewards-rules` | The merge commit; Version 1.1-interim |
| P2 | B likes A's post | The like counts; no points and no feedback |
| P3 | B saves, comments (20+ characters) and reposts A's posts | +2, +3, +5, each confirmed after the action; Home card "today" goes up by 10 |
| P4 | B shares a post: the click | "Sharing earns no points by itself" |
| P5 | A opens B's shared link while signed in and saves the post | B earns +5 once |
| P6 | B watches a video of A's that's longer than 10 seconds, all the way through, on screen | +3 once; skipping to the end earns nothing |
| P7 | B saves six posts in a day | The sixth saves, and says the daily limit is reached |
| P8 | B's My Split | One currency: score, today and this month; locked, unlocked and on hold; 2,500 target; Ways to Earn without Like; every amount Simulated |
| P9 | Founder Control Center: overview and reconciliation | They load; test accounts are excluded from the overview; each earlier member's history is unchanged |
| P10 | Hold one of B's awards, then release it | Held: still in B's score, shown as on hold, out of the 2,500 count. Released: back |
| P11 | A moderator hides one of A's posts (report, then hide) | It leaves B's For you and Topics, and search |
| P12 | A new registration (if you invite one) | The form links Rewards Rules 1.1; `ops.policy_acceptances` records `rewards 1.1-interim` |
| P13 | Nothing says payment, cash or withdrawal | True everywhere |

Not part of acceptance (deferred by your decision): the Discovery population
evaluation during early access, and noncritical usability changes until
there's member feedback.
