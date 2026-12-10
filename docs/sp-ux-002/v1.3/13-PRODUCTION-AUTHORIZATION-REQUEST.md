# SP-UX-002 v1.3 — Engagement & Experience Update: consolidated Production authorization request

Prepared December 10, 2026, after the founder's formal acceptance of the Staging build and the Accelerated Production Release instruction. This is one request. It authorizes nothing by itself. Nothing in it has been done on member Production: everything below was prepared and verified read only, on Staging evidence, in CI and on throwaway local databases.

## 1. The short answer

| Question | Answer |
|---|---|
| Can the database and app deploy today, every switch off, without affecting members or Gate 4? | **Yes, technically.** It needs two governance exceptions (E1, and E3 for timing), listed in §9. |
| Can Groups A and B be on before the pilot starts on December 12? | **Yes, technically.** It needs one governance exception (E2): the week-one review condition. Recommended timing: the morning of December 11, before the Gate 4 acceptance pass, so that pass covers the experience pilot members will actually get. |
| Earliest completion | About 2 hours of elapsed time after your authorization, of which about 15 minutes is yours (§7). |
| Groups C and D | Stay off. Group D's two migrations are not even deployed (§2). |
| Cost | None. Member Production stays on Micro compute; no new services. |

## 2. Scope and the accepted commit

**What you accepted on Staging:** `origin/staging` at **189b3d16** (the PR 285 merge), tested end to end in hosted run **48654284877**, plus your eight founder checks.

**What goes to Production:** the dev branch `claude/sp-ux-002-v1.3-dev`, merged into `main` in one pull request. Its `src` and `supabase` trees are byte identical to the accepted Staging build (src tree 499c2b3e, supabase tree c6ff2985). It differs from Staging only in documentation, test harness files and the release records below. The exact merge commit is fixed when the pull request is merged; the database apply is pinned to that commit with `expected_commit`.

**Migrations released to member Production (four):**

| Migration | What it adds | Member visible with every switch off? |
|---|---|---|
| 20270126000000 groundwork | the ten v1.3 switches (all off), shared helpers, post topic labels | No |
| 20270126100000 Home measurement | `app_home_page` (same rows as today's Home), coverage measurement tables | **No change in what members see**, but Home's server path changes for everyone (see §8, risk R1) |
| 20270126300000 topics and interests | My Interests, topic pages, Discover data | No |
| 20270126600000 Home recommendations | Group C machinery, behind `ux13_home_suggestions` (off) | No |

**Migrations that stay held (two):** 20270126400000 (feedback recognition, which adds an economic point rule) and 20270126500000 (Community Champions). This is stricter than the original plan, which released all six. Keeping them out of Production means no economic rule or Champions table exists there until Group D is separately authorized. The app already degrades without them (CI checks this through `config/rpc-ahead-of-production.json`).

**One reviewed hold guard entry, for your awareness.** The hold guard refuses a released migration that contains a word a held migration adds to a check constraint. The groundwork migration contains `feedback_recognition` as the name of a switch it creates itself (off); the held Group D migration adds the same word as a point action. No released migration reads or writes a point rule with that action, so it is a word match, not a dependency. I added one reviewed entry for exactly that pair (`REVIEWED_VALUE_USES`, the same pattern as the existing reviewed list), with a test that the guard still raises it without the entry and raises nothing else. No other guard behaviour changes. Likewise, one pinned test entry lets 20270126600000 drop and recreate `app_home_page`, which 20270126100000 creates in the same apply (so it never exists on Production beforehand); the test pins the same arguments and the same grants. Approving question 1 includes both entries.

## 3. Dependencies and conditions

**Already satisfied:**
* Founder acceptance of the Staging build, FA-01 to FA-05 (December 10).
* Hosted acceptance on Staging Micro: 3 runs, 0 Home timeouts.
* Every replaced database function keeps its exact signature, so today's app keeps working on the new schema and an app rollback stays safe.
* tx-0.3 keeps all 22 interests, 7 purposes and 81 topics of tx-0.2 with the same ids and slugs, so the sample publishing queue (2,090 approved posts) is unaffected by activation.

**Must be true before each step (mandatory safety, checked by tooling where it can be):**
* CI green on the pull request to `main`.
* A fresh backup point confirmed by you at apply time (`backup_confirmed`).
* The apply's own checks pass: identity marker, pending list, throwaway verification.
* The read-only Production diagnostic passes after the apply.
* No Gate 4 step is running at the same moment (the Connection Points test, 07d, G4-12).

## 4. Deployment sequence

| # | Step | Who | Time | Production change? |
|---|---|---|---|---|
| 0 | Pull request from the dev branch to `main`; CI runs | Claude, on your go-ahead (question 6) | about 35 min | No (read-only verification; can run while you decide) |
| 1 | Merge. Vercel deploys the app to app.splitpost.ca | Claude, on your authorization | 5 min | App only. With the four migrations absent, every v1.3 path falls back to today's behaviour |
| 2 | `deploy-db-members-production`, mode **apply**, at the merge commit: phrase, project ref, `backup_confirmed`, then the members-production environment approval | **You** start it and approve it | 10 to 15 min | Database: the four migrations |
| 3 | Read-only checks: the Gate 4 diagnostic (`docs/sp-act-001/media/gate-4/11-production-diagnostic.sql`) and member check 097 | You paste one file; Claude reads the result | 5 min | No |
| 4 | Records pull request: `appliedThrough`, the four RPCs leave the ahead-of-Production list | Claude (docs and config, standing authorization) | parallel | No |
| 5 | Activation SQL (§5) | **You**, one file in the SQL editor | 2 min | Yes: switches and taxonomy |
| 6 | Smoke test on Production (§6) | You, about 5 min on your phone; Claude reads the result | 10 min | No |

Steps 1 and 2 can run back to back. There is no separate plan run: apply lists the pending migrations and verifies them on a throwaway database before it touches Production.

## 5. Switch activation (one file)

`docs/sp-ux-002/v1.3/production/01-production-v13-activate-ab.sql`, one statement (a single do block, so the editor cannot split it). It refuses, changing nothing, unless:
* it is member Production (identity marker), you are the connection owner, and there is exactly one launch founder;
* the four migrations are recorded and pg_cron is present;
* Groups C and D are off, and tx-0.2 (or tx-0.3) is active.

Then it:
1. loads, copies and activates tx-0.3;
2. schedules the two Home jobs, measurement at 05:23 and the daily protection check at 05:47 (no Champions job), and runs today's measurement once;
3. turns on the seven Group A and B switches through `app_founder_set_switch`, with the reason recorded: `ux13_navigation`, `ux13_post_layout`, `ux13_layout`, `ux13_three_topics`, `ux13_my_interests`, `ux13_discover`, `ux13_feedback`;
4. proves the result before committing: the tx-0.3 counts, the two jobs, the seven switches on, every other switch unchanged, and Groups C and D off.

Run twice, it changes nothing. It is tested on a throwaway database shaped like member Production (`scripts/db/production-v13-founder-test.sh`): genuine members, points, rules, rewards, launch and media settings unchanged; a queued sample post publishes the same before and after.

## 6. Production verification and acceptance

Using the Staging evidence rather than repeating acceptance. After step 5:

1. The activation file's own proof block (automatic).
2. The Gate 4 read-only diagnostic again: sample publishing on schedule, Connection Points issuing, media settings unchanged.
3. Your five-minute smoke test on Production, phone first:
   * Home loads;
   * open a post, then go back, and you land where you were;
   * the header shows Insights, Help Shape Splitpost and Settings;
   * a post shows media before the caption, with at most three topic tags;
   * Discover and My Interests open;
   * send one Quick Feedback.
4. Claude checks the hosted Production pages read only, for console errors on Home, Discover and a profile.

**Pass:** all of the above. **Fail:** any member-facing error, Home not loading, or a sample post not publishing. Fail means turning the seven switches off (§7), not a fix forward on the day.

## 7. Rollback and its limits

| Layer | Rollback | Time | Limit |
|---|---|---|---|
| Groups A and B | Turn the seven switches off (Control Center, or the SQL in the staging README) | Instant | None. Members see today's experience |
| tx-0.3 | `scripts/db/taxonomy-rollback-to-tx02.sql` | Minutes | Only needed if topic data itself is wrong; sample publishing does not depend on it |
| Home measurement | `update ops.ux13_settings set measure_home = false` | Instant | Pauses Group C's baseline clock |
| App | Vercel instant rollback to the previous deployment | 1 min | Safe: function signatures unchanged |
| Database | **None.** The migrations are forward only on Production | n/a | The four migrations are inert behind switches; a defect is fixed forward. This is the existing governance rule, not a new risk |

## 8. Monitoring and intervention thresholds

During the first 48 hours, then through the pilot. Claude reads them, read only, at each Gate 4 check.

| Signal | Intervene when | Action |
|---|---|---|
| Home errors and statement timeouts (57014) | Any repeated Home error in a day, or one timeout | Turn measurement off first; if that does not clear it, switches off |
| Supabase CPU and connections (Micro) | Sustained above 70% CPU, or connections near the pool limit | Same as above; no compute increase without your approval |
| Sample publishing | Any post missing its slot | Pause and check; v1.3 switches off if it is implicated |
| Connection Points and qualified views | Any difference from the Gate 4 diagnostic's expected values | Stop and report |
| Home daily protection check | Any failed run | Report; Group C stays off regardless |

**R1, the one change that is not behind a switch:** once migration 100000 is applied, Home for everyone is served by `app_home_page`, which returns exactly today's rows and also records what was served (for Group C's baseline). That is the code path that produced the Nano timeouts on Staging, and that showed 0 timeouts on Micro. Member Production is Micro. **These results do not prove Production scalability under concurrent real-user traffic.** The intervention is one statement (measurement off), and it is in the monitoring above.

## 9. Conditions that need a founder exception

These are existing release conditions. They are not overridden silently. Each needs your yes or no.

| Ref | Existing condition (11-PRODUCTION-RELEASE-PLAN.md) | Exception requested | Why it is reasonable | What it costs |
|---|---|---|---|---|
| **E1** | Deploy only after Gate 4 closes and after one full stable pilot day | Deploy the database and app (switches off) on December 10 or 11, before Gate 4 closes | With switches off, members see today's experience; signatures unchanged; Staging and CI prove it | Gate 4's acceptance pass runs on the new schema. If a Gate 4 problem appears, there are two changes to separate instead of one (mitigated by step 3's diagnostic) |
| **E2** | Groups A and B after the week-one pilot review | Turn A and B on before the pilot starts | Pilot members get the accepted experience from first contact, and the week-one review measures one consistent experience, not a mixed week | No pilot baseline of the old experience. The review compares against Staging evidence instead |
| **E3** | No member Production change during an active Gate 4 step | Schedule the apply and activation in the gaps between Gate 4 steps (after today's Connection Points test, before 07d on December 11) | Avoids overlap without moving any Gate 4 date | Needs you to confirm the Connection Points test is finished before step 1 |

**Not an exception, a clarification that keeps a safeguard strict:** Group C's "full baseline week of coverage measurement" should count from the pilot start (December 12), not from the apply. The days before the pilot have almost no genuine members, so they say little about coverage. Earliest Group C: December 19, still subject to its coverage and monitoring requirements.

**Unchanged and not requested:** Group D (policy publication, member re-acceptance, activation), registration timing (G4-12 stays where Gate 4 puts it), publishing schedules, economic rules, media permissions, and spending.

## 10. Infrastructure and money

* Member Production: Micro, unchanged. Staging: Micro, upgraded from Nano at no extra monthly compute cost.
* No new services, no credits, no upgrades.
* API consolidation (about 35 requests per Home load) and media cleanup optimization stay deferred until pilot data shows a need.

## 11. What you would do, in total

| When | Action | Minutes |
|---|---|---|
| Now | Answer the six questions in §12 | 2 |
| Step 2 | Start the apply workflow, type the phrase, confirm the backup, approve the environment | 5 |
| Step 3 | Paste the diagnostic and check 097; send the result | 3 |
| Step 5 | Run the activation file; send the result | 2 |
| Step 6 | Five-minute smoke test on your phone | 5 |

Everything else (CI, merge, records, monitoring reads) is Claude's under the existing standing authorizations once you say yes.

**Administrative, in parallel, never blocking:** the records pull request, the decision register and implementation register entries, the Staging fixture removal, and the evidence archive.

## 12. The decisions

1. Authorize the Production deployment of SP-UX-002 v1.3 (merge to `main`, then the four migrations through `deploy-db-members-production`), every switch off?
2. Approve exception E1, deploying before Gate 4 closes?
3. Approve exception E2, turning on Groups A and B before the pilot starts, by running the activation file?
4. Approve exception E3, fitting the steps between Gate 4 activities, with your confirmation that today's Connection Points test is finished?
5. Confirm that Group C's baseline week counts from the pilot start?
6. May I open the pull request to `main` now, unmerged, so CI runs while you decide?
