# SP-UX-002 founder handover

Updated Dec 2, 2026. Prepared under delegated implementation authority; nothing
here is a founder approval. Production today: frontend `main` 271fdf5 live (PR #196 on top of ba98b99)
(PR #193, the PR #194 compatibility fix and the PR #195 compatibility guard),
database through 20261231920000 after G3 (apply run 46888973655, checks passed,
0 skipped, 5 held), rewards paused, unified economy off, advertising off,
registration closed, no new policies published.

**Release closed Dec 3, 2026** (founder acceptance of all ten Production
checks; PR #196 merged as 271fdf5 and deployed). UX-49 and UX-51 accepted;
UX-50 implemented, activation pending Privacy Notice 1.1; UX-48 superseded by
the SP-MVP-EXT-001 loyalty strategy. Main is reopened under release governance.
Record: `RELEASE-CLOSURE.md`. Activation items carried into the revised MVP
plan. Focus now: SP-MVP-EXT-001.

## 00. Dec 5: R5 closed, activation track open

Final check run 47452907530 passed at `main` 7a1ee2e (0 skipped, 4 held), and
you closed R5. Activation follows `ACTIVATION-PLAN.md`: three waves, your
Dec 5 direction recorded there, policy drafts for counsel in `policy-drafts/`.
Nothing is switched on until you authorize each wave explicitly.

## 0. Dec 4: Production release (R5, closed Dec 5)

R5 statement given Dec 4, about 18:09 UTC (PR-A merged 17:53:34 UTC, before it;
recorded as a deviation in `R5-AUTHORIZATION.md` section 8). Done: step 2
frontend (`main` 9b1ab72, founder checks passed), step 3 post-media v5
(check 47394951214, verify 47398402856), step 4 out of order 20261225000000
(verify 47399518835, apply 47402825438, queries as expected, official account
not set up), step 5 PR-B #210 (`main` 20e96f5), CI fix PR #212 (verify job
timeout 30 minutes; `main` 7d1c075), step 6 plan 47437666488 (exactly 15),
step 7 apply 47441635158 (passed; 133 checks; your queries: 12 switches false,
handover not recorded, 4 held untouched), step 8 PR-C #211 (`main` 7a1ee2e).
Final `check` run 47452907530 passed at 7a1ee2e (Dec 5). R5 closed. Every switch off.

## 0a. Dec 4: loyalty acceptance

Your hosted test after PR #203 is recorded as validation of the primary earning
journey. Your hosted acceptance run passed (29 rows, nothing kept) and the
hosted ledger reconciled in the same run. PRs #204 to #208 are merged into
staging. PR-A is open for CI only (#209, pinned at RC d4502a8). LC9 passed on
the phone (Dec 4), so staging acceptance is closed. Next for you: a fresh backup point and two-factor on GitHub and Supabase
(`R5-AUTHORIZATION.md` section 3), then the statement in section 4.

Critical path to Production (doc 40 in PR #208): staging acceptance closes, then
your one R5 authorization (`FOUNDER-DECISIONS-DEC4.md` item 1), backup point and
two-factor, PR-A into `main`, post-media redeploy, the out of order release of
20261225000000 (before PR-B: the script refuses it afterwards), PR-B (draft
ready on `claude/production-release-recording`), plan shows exactly 15, apply,
then PR-C. Activation decisions (D07, A6, handover, A11, D-7, FR-05, P18, A1 to
A3, D03) do not hold deployment.

## 0. New: SP-MVP-EXT-001 scope extension (Dec 3)

Full assessment (including your creator intelligence extension CR-01 to CR-12)
on branch `claude/sp-mvp-ext-001`, folder `docs/sp-mvp-ext-001/` (01 to 12 plus
taxonomy, policy drafts and interactive previews). Start with
`01-STRATEGIC-IMPACT.md`; decide in `10-DECISION-REGISTER.md`, group 1 first.
UX-48 is superseded (your decision). Recommended delivery: Scenario B, internal
trial Jan 11, controlled external pilot about Feb 1, 2027 (`12`).
Streams A, B and C are integrated on `claude/ext-integration` (8d76188, from
main 271fdf5, no PR): taxonomy, focus store, creator profile store,
classification queue (stand-in provider only), reading sessions, observed
creator profile and founder backfill. Every switch off; all six migrations
(20270104000000 to 20270106500000) held from member Production; post-media
must be redeployed before 20270104100000 reaches Production. Verification
against your seven classification points: `docs/sp-mvp-ext-001/14-INTEGRATION-VERIFICATION.md`.
D03 package: `13-D03-AI-RECOMMENDATION.md`. Journey 26/26, DB suite 991,
Production compat sweep 136/136. Nothing hosted touched. Next: staging
validation (needs your workflow run), stream D after FR-01 and group 1.

**Round 2 (Dec 3, later).** Everything is integrated on
`claude/ext-integration-2`, head B = 020faff (no PR): held guard, A2
preferences and P18 (20270108000000), B2 classification corrections
(20270109000000), C2 Clique loyalty engine with the founder's Dec 3 loyalty
decisions (20270110000000), D Discover ranking (20270111000000), and the
SP-UX-002 publishing refinement (7eb5056). Ten migrations held, eleven
switches off. Evidence: Vitest 1559, node 353, guards 154, members workflow
101, DB suite 71 migrations and 73 checks, rollbacks 231/0, compat 136/136,
staging dry run (exactly the ten), journeys 26+34 and publishing 57/57.
Founder package: `docs/sp-mvp-ext-001/19-CONSOLIDATED-PACKAGE.md` (12
deliverables, staging action, schedule, 21 consolidated decisions); status in
18, release plan in 17. The staging action needs a merge to `main`, which
deploys the inert frontend and the publishing refinement to app.splitpost.ca,
so it waits for the founder. Member Production also needs the official
account migration 20261225000000 released out of order (not built yet).

**Round 3 (Dec 3, later).** Integrated head `claude/ext-integration-3`
08517e3: stream T (Ask, review batches, cultural community consent, Discover
export, 20270112000000), L (bonus eligibility, cooldown tests, three-state
display, emergency authority, 20270113000000), A (synthetic 200 post
evaluation, fail-closed caps, 20270114000000), O (out of order official
account procedure, rehearsed), R (staging releases from a protected `staging`
branch). Thirteen held, twelve switches off. Founder response and gates:
`docs/sp-mvp-ext-001/29-ROUND3-RESPONSE.md`; structure 20; acceptance plan
21; status 28. Next founder action: Gates 1 and 2 (CI-only PR from
`claude/ext-staging-release-ci`, settings, then the promote PR from
`claude/ext-integration-3-promote`). Do not use
`claude/ext-staging-release-promote`.

## 1. Where things stand

| Priority | Scope | State |
|---|---|---|
| 1 | M4 Home feed and UX-43, UX-44 lists, M5 pilot settings, package A, UX-41 live points, six-stop tour, UX-46 toast, default cover | Frontend live; database pending (release below) |
| 2 | UX-45 Post Connection Score (M6b) | Built, switch off; database pending |
| 3 | UX-47 founder-managed advertising, lifecycle A and B | Built, ads off; database pending |
| 4 | UX-42 messaging | Database layer prepared on `claude/sp-ux-002-dm`, switch off, no UI; not in this release |
| Extra | M6 Discover affinity and member controls | Built, switch off; database pending |

Immediate objective: the integrated database release, so you can test the
fully integrated app. Exact steps: **DATABASE-RELEASE.md**.

## 2. Release blockers (needed for the database release, nothing else)

| # | Decision or action | Where |
|---|---|---|
| R1 | Staging apply (G1): **done**, run 46875013657 | DATABASE-RELEASE.md S1 |
| S2 | Hosted staging smoke test, 8 steps (acceptance, not an approval) | DATABASE-RELEASE.md S2 |
| R2 | Production check run (G2): **done**, runs 46883436311 and 46884840221 | P1 |
| R3 | Backup time recorded before G3: **done** | Section 4 |
| R4 | Production apply (G3): **done**, run 46888973655 at ba98b99 | P2 |
| R5 | Acceptance corrections UX-48 to UX-51 (PR #196) and your Production smoke: **done**, accepted Dec 3 | RELEASE-CLOSURE.md |

No Edge Function deployment, switch, policy or activation is part of this
release.

## 3. Governance (before the next frontend merge, not a release blocker)

| # | Item | State |
|---|---|---|
| GV1 | Lessons of PR #193 and #194: merging to `main` deploys the frontend; frontend must work with the database Production has now | `docs/RELEASE-GOVERNANCE.md` on `claude/release-compat-guard` |
| GV2 | Automated checks on every PR: a static guard (every RPC the app calls exists on Production or is declared with its tested fallback) and a browser sweep against a Production-shaped database | Same branch, in progress; then a PR for your merge (CI only, no app change) |

## 4. After deployment: feature activation and policy (separate from the release)

The database release turns nothing on. Each item below needs its own founder
authorization, and most depend on a policy publication first.

### 4a. Feature activation (switches and settings, all created off or unchanged)

| Switch or setting | Turns on | Depends on | Recommendation |
|---|---|---|---|
| `follow_lists_public` | Other members' Followers/Following lists | FR-08 notice line (privacy notice v1.1) | After notice v1.1 |
| `profile_reposts` | Visitor Reposts tab | Notice v1.1 | After notice v1.1 |
| `discover_affinity` | Affinity ranking and member Discover controls | FR-01 rules approval, notice v1.1 | Approve rules, then switch on with v1.1 |
| `post_connection_scores` | Post Connection Score (author view) | FR-03 calculation approval; public indicator also needs notice v1.1 | Author only first |
| `ads` + `adsApproved` | Founder-managed advertising | FR-05 policy texts, privacy notice and Terms covering ads, counsel decision | One campaign around Jan 5 |
| Rewards pause, cap settings (M5), unified economy | Points issuance and pilot caps | FR-02, FR-04 (Rules 1.2), FR-06 | At pilot launch |
| External access / registration | Pilot registration | FR-06 | Dec 23 target |
| `direct_messages` (not in this release) | Messaging | FR-07 D1 to D11, apply of 20261231930000 | Pilot week 3 or 4 |

### 4b. Policy and governance decisions

| # | Decision | Recommendation |
|---|---|---|
| FR-01 | Discover affinity rules and exploration layout | Approve as proposed |
| FR-02 | Repost reversal details | Literal rule; paused recommendation |
| FR-03 | Post Connection Score calculation and public indicator | Approve; author only at launch |
| FR-04 | Rules 1.2 / gam2-v2 and privacy notice v1.1: counsel review and publication | Review drafts in policy-drafts/ |
| FR-05 | Advertising policy texts | With counsel |
| FR-06 | Economic activation and pilot launch | Gates in SP-UX-002 section 6c |
| FR-07 | Messaging D1 to D11 | Approve the recommended model |
| FR-08 | Notice line for others' follow lists | Add to notice v1.1 |
| DD ratifications | DD-01, 06, 07, 09, 12, 16, 18 | DELEGATED-DECISIONS.md |

## 5. Known gaps (unchanged, after deployment)

Post Insights shows 0 verified shares while points are paused, and viewer counts
miss video watches completed while paused. Both need replacing approved M2
functions, so they wait for you.

## 6. Schedule

December 8 integrated verification: done. Database release: as soon as R1 to R4
are done (the Dec 2 backup window favours applying before Dec 3 10:00 UTC).
December 17 to 19 acceptance and December 23 launch: critical path is your
approvals and the policy and counsel items.

See STATUS.md, DATABASE-RELEASE.md and DELEGATED-DECISIONS.md for detail.
