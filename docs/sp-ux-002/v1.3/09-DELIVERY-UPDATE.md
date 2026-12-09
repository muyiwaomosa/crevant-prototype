# SP-UX-002 v1.3 — Engagement & Experience Update · Delivery update (readiness-driven)

December 9, 2026, late evening (Toronto). Prepared under the founder's Expedited Delivery Directive. The December 22, January 5 and January 7 dates are now planning targets only; each step below happens when it is ready and its gate is met. Development continues while this is read.

Four separate things, never merged together:

| Step | What it means | Who decides |
|---|---|---|
| Development complete | Built, tested locally and in CI, integrated in `claude/sp-ux-002-v1.3-dev` | Claude |
| Staging ready | Merged into `staging`, staging database applied, verified by Claude on hosted Staging | Claude, under the standing authorization of December 6 |
| Production deployment | Code merged to `main` (deploys the member app) and migrations released to member Production, **every switch off** | Founder approval |
| Feature activation | A switch turned on for members | Founder approval |

## 1. Where each stream stands

| Stream | Status | Evidence |
|---|---|---|
| S1 Groundwork, part 1 (switches, public topics read, interests table and copy, feedback types and statuses, award record) | **Done**, integrated | Migration 20270126000000 with rollback and rollback test (17/17); full local database suite (1,252 checks), script tests (565/565) |
| S1 Groundwork, part 2 (coverage and reach measurement; 3-topic label function) | In progress (Claude). The 3-topic function moved into S4 | |
| S2 Post and views | **Done**, integrated | 1,943 app tests pass on the integrated branch |
| S3 Navigation, header, profile | **Done**, integrated | Same |
| S4 Topics, My Interests, Discover, composer | In progress (parallel) | |
| S5 Home recommendations | Next (Claude), on top of S1 part 2 | |
| S6 Quick Feedback and recognition | In progress (parallel) | |
| S7 Community Champions (with P1 privacy) | In progress (parallel) | |

Every new migration is **held** from member Production in `supabase/members-held-migrations.txt`, so nothing can reach Production without its own reviewed release.

## 2. Critical path to Staging

S1 part 2 → S5 is the longest chain (S5's feed tiers need the coverage measurement). S4, S6 and S7 run alongside it. Then: integrate all streams, wire every rollback into the chain, full suites, then a pull request into `staging` with all CI checks green, staging database `apply`, hosted verification, mobile and desktop visual comparison with the approved baseline.

Gate 4 (December 10 to 11) keeps priority. It runs on member Production only and uses no Staging workflow, so Staging work does not touch it; if Gate 4 needs attention, development pauses.

## 3. Earliest dates (estimates, not commitments)

| Milestone | Earliest | What could move it |
|---|---|---|
| Development complete, all seven streams | Fri Dec 11 to Sat Dec 12 | Gate 4 attention on Dec 10 to 11; integration defects; tooling usage limits (two streams were paused for some hours today) |
| Integrated Staging, every capability in one place | Sun Dec 13 to Mon Dec 14 | CI on the pull request (the browser journeys can only run in CI: the local container cannot pull those images) |
| One founder acceptance session | Mon Dec 14 to Tue Dec 15 | Staging readiness |
| Production deployment (all code, switches off) | Tue Dec 15 to Wed Dec 16, after acceptance and your approval | Acceptance defects |
| Activation: experience, topics, interests, Discover, Quick Feedback | **Fri Dec 18 to Sat Dec 19** (after the pilot week-one review), or earlier for the items in §5 if you approve | Week-one review outcome |
| Activation: Home recommendations | After a full week of coverage measurement in Production. Measurement starts at deployment, so about **Dec 22 to 23**; otherwise Jan 2 (no releases Dec 24 to Jan 1) | Baseline week (approved dependency, kept) |
| Activation: recognition and Champions | After you authorize publication of Rewards Rules 1.5-interim and Privacy Notice 1.4-interim, and members accept | Policy authorization (unchanged) |

## 4. Consolidating Releases 1 and 2

**Recommendation: one Production deployment for everything built, with progressive activation by switch.**

* Releases 1 and 2 ship together. Release 2's only extra dependency is activating taxonomy tx-0.3 (your existing SQL step), which can happen the same day. That brings topics, My Interests and Discover forward from January 5 to about December 18 to 19, with no added risk, because each part keeps its own switch and its own rollback.
* Release 3 (recommendations) and Release 4 (recognition, Champions) are deployed in the same code but stay switched off until their own conditions are met. Nothing ready waits for them.
* Deployment and activation stay separate approvals; one deployment approval, then activation approvals grouped where safe (Release 1 and 2 switches together).

## 5. The week-one review dependency (proposal; not waived)

The pilot starts Saturday December 12, so the approved review falls around December 18 to 19. The dependency exists so week one gives a clean, undisturbed baseline.

* **Genuinely needs the review or a baseline:** Home recommendations (changes what members see first, and needs the coverage week); topics, My Interests and Discover (changes discovery behavior being measured in week one); the post layout and header (visible changes to the core screens).
* **Could safely go earlier:** the navigation fixes under `ux13_navigation` (Back that returns where you were, kept scroll position, address-bar state). These correct current behavior rather than change the experience, are low risk and individually switchable.

**Proposed change for your decision:** allow `ux13_navigation` to be activated as soon as it is deployed (about December 16), with everything else keeping the week-one review. If you prefer, keep the dependency exactly as approved; the cost is about three days for the navigation fixes only.

## 6. Safeguards kept

Visual acceptance against the baseline; full database, app, script and member Production workflow suites on every integration; held migrations and the RPC compatibility check; a guarded, tested rollback for every migration; P1 leaderboard privacy enforced in the database; 100% coverage protection before recommendations are on; existing rewards and points untouched (recognition is non-redeemable and off); policy publication and re-acceptance still required for Release 4; no new scope or spending; Production approval gates unchanged.

## 7. Founder actions

1. **Now (optional):** decide the §5 proposal (navigation fixes early, or keep the dependency as approved).
2. **Now:** confirm whether recognition and Champions may be switched on **on Staging only** for acceptance (they stay off in Production until policy authorization). Everything else on Staging is covered by the December 6 standing authorization.
3. **About Dec 14 to 15:** one acceptance session, from the consolidated checklist (it comes with the Staging readiness report).
4. **After acceptance:** one Production deployment approval (all code, switches off, held migrations released), then the activation approval for Releases 1 and 2 after the week-one review.
5. **Later:** policy authorization for Release 4, when you choose.
