# Wave 2 release: the one staging acceptance session

Release branch `claude/wave2-release` (head in section 5). It holds the
integrated release: content alignment (creator subject, topics and purpose;
all 22 subjects), Discover For you, the rewards consolidation (one Connection
Points total, Clique points in the score, 10-point referrals with no caps,
monthly cutoff settlement that leaves the balance alone, supporter
qualification retired), D4, and the frontend for all of it. One migration:
`20270117000000_creator_post_labels.sql`. No Edge Function or workflow
changes. Nothing here touches member Production.

Throughout: paid AI, AI classification, advertising, the unified economy,
real settlement and external registration stay off.

## 1. Deploy to staging (about 15 minutes)

**S1. Merge the staging PR** (link in section 5). It is a squash merge into
the protected `staging` branch; CI must be green. Vercel then rebuilds the
staging app (https://splitpost-app-git-staging-crevant.vercel.app) from
`staging` by itself.

**S2. Database plan.** Actions,
[Deploy database to staging](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-staging.yml),
Run workflow, branch **`staging`**:
* mode: `plan`
* confirm_project_ref: `kpudeppgokpjhvaqrprn`

Expected: one pending migration, `20270117000000`. Anything else: stop and
send me the run link.

**S3. Database apply.** The same, mode `apply`. Approve the `staging`
environment when asked. Expected: 1 migration applied, every check passes.

**S4. Turn it on (SQL editor, staging only).** Supabase, project
`crevant-staging`, SQL editor: paste all of
[`sql/staging-wave2-activate-full.sql`](sql/staging-wave2-activate-full.sql) (it also loads and activates the approved tx-0.2
taxonomy, turns AI classification off, turns the legacy unified economy off through the audited
`ops.set_economy_setting`, and lists every unmet prerequisite in one message) and run it. It refuses and changes
nothing unless the release is applied. It resumes staging rewards, puts EB2 (the approved
copy, `loyalty-eb2-a`) in force, turns on `reading_sessions`,
`clique_loyalty`, `creator_profiles`, `focus_areas`, `member_preferences` and
`goal_discover`, and activates the Discover ranking `dr-0.1-approved`. Safe to
run twice. Expected at the end: those switches true, every classification
switch false, `loyalty-eb2-a`, `reading-v1`, handover recorded, rewards not
paused, unified economy false.

## 2. Critical journey smoke test (10 to 15 minutes, founder decision Dec 5)

Settlement, referral eligibility, edge cases, security and regression are
covered by the automated evidence in section 5; they are not repeated here.
Use your founder account (A) and one second account (B) that is not in A's
Clique yet.

| # | Who | Do | Pass if |
|---|---|---|---|
| 1 | A | Create a post, choose a subject from the chips, publish | It publishes; no error |
| 2 | B | Discover, For you | Posts load, each with a plain reason; no error screen |
| 3 | B | Open A's profile: Follow, then add A to your Clique | Both confirmed |
| 4 | A | Publish one more post | |
| 5 | B | Open that post and stay on it about 10 seconds | "+4 Connection Points" appears |
| 6 | B | My Split | One Connection Points total, no levels, no Locked or Unlocked |

Only a release blocker stops Production: a broken step above, a security or
privacy problem, wrong points, data integrity, or a failed deployment. Anything
else goes in the post-release backlog.

## 3. After the session

* **Passed:** tell me, with your written Production deployment authorization.
* **Blocker:** send me a screenshot; I fix it and you repeat only that row.
* **Anything else:** post-release backlog.
* **Back out (staging only, if needed):** Control Center, turn the four Wave 2
  switches and `clique_loyalty` off with a reason. To remove the release
  itself: `scripts/db/staging-rollback-creator-post-labels.sql` and its typed
  phrase.

## 4. Production deployment (after the smoke test passes and you authorize it in writing)

Deployment only: the release goes to member Production **inactive**. Every
switch stays off, so members see no change. Activation (Wave 1, Wave 2) and
external pilot access are separate later steps, each after policy clearance and
your authorization.

**P1. Merge the Production PR** into `main` (link in section 5; squash, CI
green). Merging deploys the frontend to member Production; it works on the
current Production database (all new calls have fallbacks). Copy the full
commit SHA of the merge commit on `main`.

**P2. Plan.** Actions,
[Deploy database to member Production](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-members-production.yml),
Run workflow, branch `main`:
* mode: `plan`
* expected_commit: the full SHA from P1
* confirm_project_ref: `brfdqkondnnzsguailcc`

Approve `members-production` when asked. Expected: one migration to push,
`20270117000000`; the four held ones (20261223000000, 20261224000000,
20261226000000, 20261227000000) listed as held. Anything else: stop and send me
the run link.

**P3. Backup.** Supabase, project splitpost-members-production, Database,
Backups: confirm a backup from today exists (or create a restore point).

**P4. Apply.** The same workflow:
* mode: `apply`
* expected_commit: the same SHA
* confirm_project_ref: `brfdqkondnnzsguailcc`
* confirm_phrase: `APPLY TO MEMBER PRODUCTION`
* backup_confirmed: ticked

Approve `members-production`. Expected: 1 migration applied, every check
passes.

**P5. Check (read only).** The same workflow, mode `check`, same SHA and
reference. Send me the run link; I record the apply (PR-C) and confirm.

**Activation afterwards (separate authorizations):** Wave 1 per `WAVE1-RUNBOOK.md` (W1.3 now puts `loyalty-eb2-a` in force); Wave 2 per `WAVE2-RUNBOOK.md`, which loads the taxonomy first (W2.1), then the ranking, then the switches.

**P6. Phone check (2 minutes).** Open the Production app, sign in, open Home,
Discover and My Split. Everything looks as it did yesterday (switches are
off).

Points to confirm at the handover (no action needed for staging):
`reading-v2` values (20 open sessions, 600 qualifications a minute, 10,000
sessions an hour: technical limits, not earning limits); supporter allocations
locked before the handover unlock at the next close; the [COUNSEL] markers in
Rules 1.2 sections 5 and 11. (Privacy Notice 1.1 no longer describes the
observed summary; it returns with automatic labelling in Wave 3.)

## 5. Evidence and links

* Release: `claude/wave2-staging` 608314e, one signed commit on `staging` d4502a8 with the tree of `claude/wave2-release` 27667e4 (CI fully green).
* Staging PR: https://github.com/muyiwaomosa/crevant-prototype/pull/214 (replaces #213, which an unsigned commit inherited from main blocked)
* Production PR: https://github.com/muyiwaomosa/crevant-prototype/pull/215 (one signed commit on `main` 1ef47fa: the same tree plus the release record; hold rules pass; held: 20261223, 20261224, 20261226, 20261227)
* Local results on the merged release: typecheck pass; unit tests 1698
  passed; script tests 510/510; RPC Production compatibility pass; DB suite
  1168 pass; rollback 17/17. `staging-wave2-activate.sql` on a local stack:
  refuses with no active taxonomy; first run turns everything on; second run
  changes nothing.
* Integrated real-backend journey (`e2e/wave2-integrated-journey.e2e.cjs`):
  **112/112 pass**, no CSP violations or console errors, on a fresh local
  database after `rewards-journey` (29/29) and `loyalty-reading-journey`
  (44/44). It found one defect, now fixed (f879b57): once consolidated, the
  referral copy said 20 points; it now says the 10 the server awards.
* Settlement, substantive and independent of hosted staging's November: a past
  month the journey controls (2001-01), cutoff 2001-02-01 05:00 UTC (00:00
  Toronto), recorded apart from the close time. $100.00 content ad revenue gives
  a 2000 cent pool (exactly 20%). Eligible points 22: member M 18 (two reads
  before the cutoff, 4 + 4, and an approved 10 point referral), joiner R 4.
  M 2000 × 18/22 = 1636 cents, R 2000 × 4/22 = 363 cents, 1 cent stays in the
  pool. Out of the month: a read confirmed after the cutoff and an award held at
  the cutoff and released later (8 points, next period). The own-audience 10
  never takes part, though backdated before the cutoff. One settlement entry
  per eligible award; the close writes neither points ledger; closing again is
  refused ("That month is already closed."). M's balance, lifetime total and
  Connection Score are unchanged; My Split shows $16.36 simulated earnings and
  8 points this month.
