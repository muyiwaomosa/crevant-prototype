# SP-GAM-003 Production release: the Connection Economy

Status: **controlled Production release authorized (Nov 29), as one session
(section 9); preferred activation date December 1, 2026.** Nothing has been
applied to member Production (`brfdqkondnnzsguailcc`) yet.

Scope: the approved SP-GAM-003 capabilities, released as one controlled
change:
* the held migrations 20261230000000 (the Connection Economy) and
  20261231000000 (the Discover corrections);
* a small guard, 20261231100000, that closes the one conflict this
  preparation found (item 6);
* the in-app acceptance of a later policy version, 20261231200000, and its
  server-side enforcement, 20261231300000 (section 4);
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
| Server-side enforcement (20261231300000) on a real local Supabase stack (non-superuser `postgres`, as on staging and Production): every staging-safe check, test 435, check 050 | Passed |
| Browser journey of the 1.0 to 1.1 transition with a controlled fixture (`e2e/policy-reacceptance.e2e.cjs`) | 17 of 17 passed |
| Rollback of the enforcement (`rollback-policy-acceptance-enforcement-test.sh`) | 15 passed |
| Member Production deploy simulation with all five release migrations | 88 passed |
| Manual staging acceptance journey (`review_fixture_supporter`: the step, the tick, accept, no repeat) | **Deferred** by founder decision (Nov 29), not passed. The pre-acceptance checks passed on staging. The journey runs as step 2 of section 9 |

Still to run: the deferred staging journey (section 9, step 2).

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
* **The server enforces it too (20261231300000, founder decision of Nov 29).**
  While a member has a required version they haven't accepted:
  * every ordinary member function refuses with `policies_not_accepted`
    (feed, posting, following, comments, rewards, the Control Center);
  * still available: seeing and accepting the documents, privacy and deletion
    requests, and signing out;
  * no Connection Points are recorded for them, including awards that someone
    else's action would trigger (a verified share, a qualified referral). The
    contribution is listed in `sim.unrewarded` as `policies_not_accepted`, and
    it is never rewarded later;
  * nothing changes for members who have accepted every required version, and
    existing records, points and balances are untouched.

  The member's identity checks are kept unchanged in
  `social.current_member_policy_exempt()`. Only the six exempt functions use
  it. (Attaching a setting to those functions instead needs a superuser,
  which Supabase doesn't give migrations. A real local Supabase stack caught
  this before staging.)
* **Why the founder and leadershipwisdom accounts saw no step on staging:**
  they already have `1.1-interim` acceptance records, and the step appears
  only for versions not yet accepted. To see where those records came from:
  ```sql
  select p.username, a.document, a.version, a.source, a.accepted_at
  from ops.policy_acceptances a join public.profiles p on p.id = a.user_id
  where a.version = '1.1-interim' order by a.accepted_at;
  ```
* **The 1.0 to 1.1 transition itself** is proven by the controlled fixture
  journey. A member registered accepting Rewards Rules 1.0 has points, then
  1.1 becomes required:
  * the server refuses before acceptance, and the member earns nothing;
  * the step appears first; nothing is accepted without the member's own tick
    and click;
  * the server records `1.1-interim in_app reaccept-v1` beside the earlier
    `registration` row;
  * points are unchanged;
  * the step doesn't come back after a reload or a new sign-in;
  * access and earning resume.

  On staging, `review_fixture_supporter` has no acceptance records at all. The
  staging app publishes 1.1, and the server records only the versions the app
  shows, so that fixture can't first accept 1.0 there. Giving it a 1.0 history
  would mean writing an acceptance on its behalf, or requiring 1.0 again on
  staging, which would touch genuine accounts. Neither is done. On staging,
  the fixture shows the same mechanism with all four documents outstanding
  (section 9, step 2). On Production, step 9 covers an account that really
  accepted 1.0.
* **Evidence:**
  * `supabase/tests-local/430_policy_reacceptance.sql` and
    `435_policy_acceptance_enforcement.sql`;
  * checks `049` and `050`;
  * the browser journey above;
  * staging rollbacks and their tests (13 and 15 passed);
  * five app tests.
* **The privacy notice** needs no change while `profile_scores` stays off.

## 5. One controlled release

The database release, the policy transition, turning off the legacy
progression switch and the economy activation run as one session, in the
order of section 9 (founder decision of Nov 29). Applying 20261230000000
makes gam2-v1 the active schedule at once, even with the economy off, and
Rules 1.0 promises that changes are published before they take effect. So
point issuance is paused before the apply, and resumed only after everything
below:
1. pause point issuance;
2. the apply;
3. publishing Rules 1.1;
4. requiring 1.1, which restricts every existing member who hasn't accepted
   it immediately, until they accept in the app;
5. turning `progression` off;
6. turning the unified economy on;
7. resuming point issuance.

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

## 9. Release session: one sitting, in this order

Founder decision of Nov 29: Stage A (deployment) and Stage B (activation) run
in **one coordinated session**, so members spend as little time as possible in
an intermediate state. Preferred activation date: **December 1, 2026**, the
effective date in Rules 1.1. If the session moves to another day, I change
the date in PR #184 first.

Links:
* Actions: [Deploy database to member Production](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-members-production.yml)
* SQL Editor: [member Production](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/sql/new), [staging](https://supabase.com/dashboard/project/kpudeppgokpjhvaqrprn/sql/new)
* [Member Production backups](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/backups/scheduled)
* [Vercel `splitpost-app` deployments](https://vercel.com/crevant/splitpost-app/deployments)
* Scripts, all read only (open the file on GitHub, copy, paste):
  * [preflight](https://github.com/muyiwaomosa/crevant-prototype/blob/main/scripts/db/release-preflight.sql)
  * [snapshot](https://github.com/muyiwaomosa/crevant-prototype/blob/main/scripts/db/release-snapshot.sql)
  * [verify](https://github.com/muyiwaomosa/crevant-prototype/blob/main/scripts/db/release-verify.sql)
  * [policy check](https://github.com/muyiwaomosa/crevant-prototype/blob/main/scripts/db/policy-acceptance-check.sql)
* Rules 1.1 PR: [#184](https://github.com/muyiwaomosa/crevant-prototype/pull/184), merged only at step 7.

Stays off throughout: the held migrations 20261223000000 to 20261227000000,
`profile_scores`, advertising, real payments and historical points
conversion. Every historical point, balance and acceptance record is kept.

**Stop rule.** If any result differs from what's expected, stop and send it to
me. Don't rerun a failed step.

### Progress record (updated November 30)

| Step | Status | Evidence |
|---|---|---|
| 1. Backup, release commit, preflight, snapshot, plan | **Done** | Backup Nov 29 10:00:34 UTC. Release SHA `167ef5610301476bbbb0305bde155a45887c8832`. Preflight as expected, except one founder account with no acceptance records (resolved in step 9). Snapshot baseline: 69 tables, 3 memberships, 8 acceptances, 0 ledger entries, settlements, qualifications and revenue entries. Plan run 46326094799: exactly the five migrations |
| 2. Deferred staging journey | **Done** | Founder report, Nov 29 |
| 3. Rules 1.1 approval | **Done** | Approved for controlled early access, effective November 29, 2026 (#184, #186) |
| 4. Pause point issuance | **Done** | `paused = true`, `d6-v1`; the 8 counts unchanged |
| 5. Apply | **Done** | Run 46327825527: the five migrations applied, held migrations untouched, checks 046 to 050 passed |
| 6. Verify | **Done** | Counts unchanged; verify script as expected; a non-founder account opened Home normally |
| 7. Publish Rules 1.1 | **Done** (early) | #184 merged before the session; effective date corrected in #186 |
| 8. Require re-acceptance | **Done** | Founder report, Nov 30 |
| 9. Founder and test member journeys | **Founder done**; test member outstanding | The founder's access was restored through acceptance |
| 10. Progression off, unified economy on | Outstanding | |
| 11. Resume point issuance | Outstanding | |
| 12. Targeted acceptance and record | Outstanding | Includes the end-to-end Connection Points check |

**Out-of-sequence merge.** #187, the Rules 1.1 copy correction (D9), was
merged on November 30 at 18:08 UTC, before step 11, rather than after it. It
changes app copy only; there's no database, script or workflow change since
the release SHA. Its only visible effect before step 10 is that the tour's
Earn step already describes supporters qualifying by Connection Score while
`progression` is still on. Setup step 6 adjusts to the economy setting by
itself. Members are at the acceptance step at the moment, so exposure is
minimal, and completing step 10 resolves the difference. No rollback is
needed.

### Before the session

* **Approve the Rules 1.1 text** in #184 (step 3 below). It can be approved
  ahead of the session.
* **Approve restricting ordinary app access until acceptance** (step 8).

### The session

**1. Backup, release commit, preflight, snapshot, plan**
* **1a. Backup.** Confirm a daily backup from the last 24 hours, and note its time.
* **1b. Release commit.** The release commit is the latest `main`. I confirm
  its full SHA and that its migrations are exactly those of `607ab2b`
  (#183). Check that the app.splitpost.ca Production deployment in Vercel
  shows that SHA.
* **1c. Preflight.** Run the preflight script. Expected:
  * release migrations not yet applied: 0;
  * latest applied: 20261229000000;
  * d6-v1;
  * not paused;
  * 0 supporter qualifications;
  * 0 duplicate settlements;
  * every policy 1.0-interim;
  * last row (accounts held at the step from the apply): **none**.
* **1d. Snapshot before.** Run the snapshot script and keep the result.
* **1e. Plan.** Run Deploy database to member Production with:
  * mode `plan`;
  * expected commit: the step 1b SHA;
  * project `brfdqkondnnzsguailcc`.

  Expected:
  * pending exactly 20261230000000, 20261231000000, 20261231100000,
    20261231200000 and 20261231300000;
  * held 20261223000000 to 20261227000000.

**2. The deferred staging acceptance journey.** This is the manual step the
founder deferred on Nov 29. It isn't recorded as passed until now. The
pre-acceptance check already ran on staging (the feed refused, no award, 606
CP in 45 entries), so it isn't repeated. On the staging app, in a private
window, signed in as `review_fixture_supporter`:
* **Updated Splitpost policies** appears, with nothing else of the app;
* Accept and continue without the tick records nothing;
* tick, then Accept and continue: the app opens;
* reload, then sign out and back in: the step doesn't return.

Then, in the staging SQL Editor, run the policy check once. Expected:
* four `in_app` rows (rewards `1.1-interim`);
* outstanding none;
* the feed `works`;
* an award `awarded`;
* points `45 / 606`.

**3. Approve Rewards Rules 1.1.** Read the complete text in #184
(`docs/policies/interim-1.0/REWARDS-RULES.md`), effective December 1,
2026. Approval is required before step 7.

**4. Pause point issuance.** This is the audited emergency control (section 8,
level 3). It records who and why in `sim.reward_settings.updated_by`. Paused
awards write nothing. Members can still post, save and comment.
```sql
update sim.reward_settings set paused = true, updated_at = now(), updated_by = 'owner:SP-GAM-003 release session: paused before the apply' where id;
select paused, rule_version, updated_by from sim.reward_settings where id;
```
Expected: `true | d6-v1 | owner:SP-GAM-003 release session: paused before the apply`.
Rollback: the same update with `false`.

**5. Apply the five migrations.** Run the same workflow as 1e with:
* mode `apply`;
* the phrase `APPLY TO MEMBER PRODUCTION`;
* "backup confirmed" ticked.

Expected: exactly the five applied, and checks 046 to 050 pass. The schedule
is now gam2-v1, but nothing earns while paused.

On member Production this is fixed forward. The staging rollback scripts are
not used here, and restoring the backup is for catastrophic corruption only
(section 8).

**6. Verify history, access and integrity.**
* Run the snapshot script. Every table that existed in 1d must match.
* Run the verify script. Every row equals expected, except these at this
  point:
  * `progression` still on;
  * economy `false`;
  * rewards paused `true`.
* `select document, version from ops.policy_requirements order by document;`
  should still be all `1.0-interim`.
* Sign in as yourself and as test account A. Home opens with no acceptance
  step.

**7. Publish Rules 1.1.** Merge #184 once its CI is green. Wait until the
Vercel Production deployment is Ready, then check that `/rewards-rules` shows
`1.1-interim`. New sign-ups are refused until step 8, so go straight on.
Rollback: in Vercel, promote the previous deployment.

**8. Require explicit re-acceptance.**
```sql
select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.1-interim', 'SP-GAM-003: Rewards Rules 1.1 published');
```
**From this statement on, every existing member who hasn't accepted 1.1 is
restricted at once, whether or not they are signed in, before any member
test:**
* on their next page load or sign-in, they see only the acceptance step;
* an app that is already open gets "Please accept the updated Splitpost
  terms and policies to continue" on its next action;
* the server refuses their ordinary member functions;
* it records no Connection Points for them; their activity is listed as
  `policies_not_accepted` and is never rewarded later;
* reading the policies, privacy and deletion requests, and signing out still
  work.

There is no per-account requirement, so no member test can come before this
exposure. That is why step 2 was the targeted journey, and step 9 follows
immediately. Rollback, which lifts the restriction for everyone at once: the
same statement with `'1.0-interim'` for rewards, together with step 7's
rollback.

**9. Verify the founder and test member journeys.**
* Sign in as yourself. Accept, and the app and the Control Center open.
* Sign in as test account A. You see **Updated Splitpost policies** with
  Rules 1.1 and "What changed". Accept, and the app opens. Reload: no step.
* Run the policy check with A's username in its first statement. Expected:
  * outstanding none;
  * the feed `works`;
  * A's records include `rewards 1.1-interim in_app` beside the earlier
    `rewards 1.0-interim` row;
  * A's points as in 1d.

If either journey fails, use step 8's rollback and stop.

**10. Legacy progression off, then the unified economy on.**
* In the Control Center, under Switches, turn Progression off, with the
  reason "SP-GAM-003: supporters qualify by Connection Score; creator goals
  are reviewed by the founder". Rollback: switch it on.
* Then:
  ```sql
  select ops.set_economy_setting('founder', 'unified_economy', true, 'SP-GAM-003 controlled Production testing authorized');
  select feature, enabled from ops.feature_switches where feature in ('profile_scores', 'ads') order by feature;
  ```
  Expected: `ads false`, `profile_scores false`. Rollback: the setting with
  `false`. CP already earned keeps its state.

**11. Resume point issuance.**
```sql
update sim.reward_settings set paused = false, updated_at = now(), updated_by = 'owner:SP-GAM-003 activated' where id;
```
Then run the verify script. Every row equals expected:
* economy `true`;
* `progression` off;
* not paused.

Rollback: pause again (step 4).

**12. Targeted Production acceptance, then the record.** Work through section
10 with test accounts A and B. Run the creator check (section 6) before your
first creator review. Then I record the release, your decisions, the deferral
and the step 2 result in `docs/LEGAL-GOVERNANCE.md` and
`docs/MEMBER-PRODUCTION.md`, in a reviewed PR.

## 10. Production acceptance checklist

Use your two test accounts, A and B. B doesn't follow A, and A's posts are in
B's interests.

| # | Check | Expected |
|---|---|---|
| P1 | app.splitpost.ca build tag; `/rewards-rules` | The merge commit; Version 1.1-interim |
| P2 | Test account A's re-acceptance (done in section 9, step 9) | Recorded: `rewards 1.1-interim in_app` beside the earlier 1.0 row; no step after reload; points unchanged |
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
