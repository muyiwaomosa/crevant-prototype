# SP-UX-002 v1.3 — Engagement & Experience Update: Staging readiness and founder acceptance

Prepared December 10, 2026 under the Expedited Delivery Directive. Gate 4 (SP-ACT-001) runs on member Production on December 10 and 11 and takes priority: nothing in this document touches Production, and no Staging step below is started before G4-12 registration has opened on December 11.

## 1. What is ready

All seven streams are built and integrated on one branch (`sp-ux-002-int`, carried into `claude/sp-ux-002-v1.3-dev`). Six migrations, all held from member Production (`supabase/members-held-migrations.txt`):

| Migration | What it adds | Switches |
|---|---|---|
| 20270126000000 groundwork | Interests table, post topics, Help Shape Splitpost statuses | ux13_navigation, ux13_post_layout, ux13_layout, ux13_feedback |
| 20270126100000 home measurement | Server side Home coverage records and the founder coverage report | none (measure_home setting) |
| 20270126300000 topics and interests | Three topics per post, My Interests, Discover, topic pages, unified search | ux13_three_topics, ux13_my_interests, ux13_discover |
| 20270126400000 feedback recognition | 50 recognition points, not redeemable, outside simulated rewards and the Connection Score | feedback_recognition |
| 20270126500000 Community Champions | Opt in rankings, live privacy on every read | community_champions |
| 20270126600000 Home recommendations | Labelled suggestions (at most 1 in 5), automatic protection and the founder panel | ux13_home_suggestions |

Every switch ships off. With every switch off the app behaves exactly as it does today; the full regression suites prove that.

## 2. What Claude has verified locally

| Check | Result |
|---|---|
| Full database suite on a fresh database with all migrations | passing (see §7 for the final run) |
| Member workflow test (Production release path, held migrations stay held) | passing |
| App unit suite, type check, RPC compatibility | passing |
| Script tests | passing |
| Guarded Staging rollback for each of the six migrations, newest first, each followed by the next older one | 6 of 6 pass |
| tx-0.3 trial load | 22 interests, 257 topics, 254 selectable, exactly the approved figures |
| Acceptance audit of every criterion in 07-TRACEABILITY.md | see 07-TRACEABILITY.md; open items in §6 |

## 3. Staging runbook

Steps marked **Claude** fall under the December 6 standing Staging authorization (RELEASE-GOVERNANCE.md). Steps marked **Founder** need you, because no Staging workflow can set switches, load the taxonomy or schedule jobs.

Your steps 4, 5 and 7 are consolidated into one SQL file, and the review content into a second: [staging/README.md](staging/README.md) has the exact files, order, expected results and undo.

1. **Claude.** Open a pull request from the dev branch into `staging` (staging is 46 commits behind main, so this also brings Staging level with main). Merge once CI is green.
2. **Claude.** Run `deploy-db-staging` in `plan`, check the plan lists exactly the expected migrations, then `apply`, then `check`.
3. **Claude.** Confirm the Staging frontend deployed from `staging` on Vercel and that the app with every switch off matches today.
4. **Founder.** Load and activate taxonomy tx-0.3 in the Staging SQL editor, exactly as in [taxonomy/TX-0.3-LOAD.md](taxonomy/TX-0.3-LOAD.md): run the load SQL (`scripts/taxonomy/load.mjs --sql` output), then the activation copy (`scripts/db/taxonomy-tx03-activation-copy.sql`, which makes the 176 new topics active in the draft, each change recorded), then activate as founder. Rollback is `scripts/db/taxonomy-rollback-to-tx02.sql` and roll forward `scripts/db/taxonomy-roll-forward-to-tx03.sql`: the existing activate function cannot bring back a retired release, so 03-TAXONOMY.md step 6 is done with these two files. Both only switch between the stored releases, refuse unless the expected one is active, and record a reason.
5. **Founder.** Schedule the three nightly jobs in the Staging SQL editor:
   ```sql
   select cron.schedule('ux13-home-measure', '23 5 * * *', 'select analytics.home_measure()');
   select cron.schedule('ux13-home-daily-check', '47 5 * * *', 'select ops.home_daily_check()');
   select cron.schedule('ux13-champions-refresh', '53 5 * * *', 'select sim.champions_refresh()');
   ```
6. **Claude.** Seed the review accounts and content with `staging-review-fixture` (existing fixture accounts only, no pilot membership activation).
7. **Founder.** Turn the switches on in Control Center › Operational switches, in this order: ux13_navigation, ux13_post_layout, ux13_layout, ux13_three_topics, ux13_my_interests, ux13_discover, ux13_feedback, ux13_home_suggestions, then feedback_recognition and community_champions only if you approve them for Staging (question 2 below).
8. **Claude.** Run the visual comparison against `baseline/screenshots` at 390 px and 1440 px for every screen listed there, and the twelve journeys below in a browser, then report the differences found before your session.
9. **Founder.** Acceptance session using §4.

Rollback on Staging at any point: turn the switches off (immediate), and if needed run the guarded rollbacks newest first (`scripts/db/staging-rollback-ux13-*.sql`), each of which refuses if it would lose anything it should not.

## 4. Founder acceptance checklist, by member journey

Where: Staging app, signed in as a fixture member (and as yourself for the founder panels), on a phone and on a desktop browser. "Claude verified" means an automated test proves it and Claude has checked it in a browser on Staging before your session.

| # | What to test | Expected result | Claude verified | Depends on you |
|---|---|---|---|---|
| 1 | Discover › Sports › Football (Soccer) › Back › Back | Back on Discover, scrolled where you were, rows where they were | Journey test with ux13_discover on | Feel of the scroll on a real phone |
| 2 | Discover › search "foot" › open a creator › Back | Query and results still there | Journey test on the new search page | |
| 3 | Profile › open a post › Back | Back on the profile at the same place | Journey test | |
| 4 | Profile › Settings › My Interests › Back | Back on Settings | Journey test | |
| 5 | My Interests: remove Football (Soccer); then turn off Suggested posts on Home | The Football suggestion leaves Home; then all suggestions go | Database and app tests | |
| 6 | My Interests: pick a Health & wellness topic | Asked once, in plain words, before it is used | App and database tests | Wording reads right to you |
| 7 | Create: write, add a photo, pick up to 3 topics, Publish | Photo above the caption; categories added for you; post at the top of Home with no view count until 5 views | App and database tests | |
| 8 | Header feedback icon › send an idea › My feedback; try "dark mode" | Status tracked; duplicate handled | App and database tests | Recognising one item and seeing 50 points that are not redeemable (if feedback_recognition is on) |
| 9 | My Split › Community Champions › Weekly, Monthly, All-time; turn off Show me | Rankings change; you disappear at once, with no reload | Database privacy tests, no-store header | Only if community_champions is on for Staging |
| 10 | Own post › tap the eye | Explains what the public count means | App test | |
| 11 | New member account: Home | Welcome line, empty Clique hint, labelled Picked for you posts with Follow; following moves that creator above suggestions | Database and app tests | |
| 12 | Established member: scroll Home | Unseen Clique, followed creators, reposts, then at most one labelled suggestion in five, never inside the Clique block | Database tests | |
| V | Visual comparison: every screen in baseline/screenshots, mobile and desktop | Matches the accepted baseline | Side by side screenshots supplied by Claude | Visual acceptance is yours |
| F | Founder views: Control Center Home recommendations and coverage panels | Switch state, protection status, coverage and follows by source | App tests | Numbers make sense to you |
| R | Switches off again | App exactly as before | Regression suites | |

## 5. Consolidated Staging authorization request

One request covering everything above that is not already under the standing authorization:

1. You run the tx-0.3 load and activation SQL on Staging (step 4).
2. You schedule the three nightly jobs on Staging (step 5).
3. You turn on the v1.3 switches on Staging only (step 7), including whether feedback_recognition and community_champions are included.
4. You hold a hosted UX acceptance session on Staging (§4), which the standing authorization does not cover.

Nothing here touches Production, publishes a policy, changes economics on Production, activates pilot membership or spends money.

## 6. Open items

Tracked in IMPLEMENTATION-REGISTER.md. Items still open at the time of writing: the founder screen for held Champions weeks (SQL only for now), the 52 px offset of the video view count, the deletion of the retired PostTile component (needs your approval), and My Split showing Recognized points separately from what the Connection Score reflects (as approved).

## 7. Final run record

December 10, 2026, on the integrated branch with every gap fix and the taxonomy tests:

| Suite | Result |
|---|---|
| Full database suite on a fresh database (1,284 PASS checks, including the tx-0.3 load, rollback and roll forward test) | exit 0 |
| Member workflow test (Production release path, pooler checks included) | 130 passed, 0 failed |
| Script tests | 569 passed, 0 failed |
| App unit tests | 2,019 passed, 3 skipped |
| Type check, RPC Production compatibility | clean |
| Guarded rollbacks of all six migrations, newest first | all pass |

Browser journeys and visual comparison run in CI and on hosted Staging (steps 1 and 8); the local container cannot pull those images. Their results, and the founder's review instructions, are in [12-FOUNDER-ACCEPTANCE-PACK.md](12-FOUNDER-ACCEPTANCE-PACK.md).
