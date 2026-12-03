# SP-MVP-EXT-001 round 2: consolidated package for the founder (19)

Dec 3, 2026. Prepared under delegated implementation authority in answer to the
founder direction of Dec 3 (section 12), the loyalty clarifications, the
loyalty decisions and the publishing refinement acceptance. Nothing here is a
founder approval. Nothing touched `main`, staging, member Production, Vercel, a
hosted database, a workflow or a paid API. Points, cover uploads, advertising
and external registration stay off; Production rewards stay paused; no real
member content went to any AI provider.

## 1. The twelve deliverables

| # | Deliverable (direction section 12) | Where |
|---|---|---|
| 1 | Human Needs Matrix v0.2 with change register | 03, `taxonomy/needs-matrix.v0.2.json` |
| 2 | Problem, outcome, capability and topic mappings | 03, 04, `taxonomy/content-taxonomy.v0.2.json`: 607 listed mappings, 736 in all, 149 waiting for a human reviewer and never served |
| 3 | Revised taxonomy and remaining classification decisions | 04, 15 |
| 4 | Simplified consumer and creator onboarding previews | 08, `previews/index.html` |
| 5 | Loyalty simulation of the four alternatives | 06 R4, R13 |
| 6 | Recommended loyalty model with evidence | 06 R1, R8: EB2 |
| 7 | Impact of uncapped base on publishing incentives and future funding | 06 R5, R5.1, R7 |
| 8 | My Split, creator profile and points feedback previews | 08, `previews/index.html` (updated to EB2) |
| 9 | Stream D progress and the ranking framework | 16 |
| 10 | D03 provider authorization package | 13, 15 |
| 11 | Staging readiness and exact founder action | 17 section 6, 18, this document section 3 |
| 12 | Critical path, outstanding decisions, provisional schedule | this document sections 4 and 5; 12 |

Publishing refinement (SP-UX-002): `docs/sp-ux-002/PUBLISHING-REFINEMENT.md`
and `docs/sp-ux-002/publishing-previews/index.html` on the integrated branch;
your five acceptance checks are STAGING-ACCEPTANCE rows 77 to 81.

## 2. What is built and proven

Integrated head **B = 020faff** on `claude/ext-integration-2` (status in 18):
streams A, B, C (round 1), the held guard, A2 preferences and privacy, B2
classification corrections, C2 Clique loyalty engine with your Dec 3 loyalty
decisions, D Discover ranking, and the publishing refinement. Ten migrations,
all held from member Production, eleven switches, all created off.

Evidence on local stacks: tsc; Vitest 1,559; node tests 353; taxonomy 48;
loyalty simulation 35; guards 154; members workflow 101; database suite with 71
migrations and 73 checks; rollback chain 231 of 231; Production compatibility
136 of 136; staging dry run (exactly the ten applied, 73 checks after); the
MVP journey 26 plus 34, including reconciliation, the reciprocal and high
volume false positive cases, hold release and decline, and the emergency
pause; publishing journey 57 of 57.

## 3. The exact staging action

**"Release integrated head B (020faff) to staging."** Steps in 17 section 6:
merge a pull request of B into `main`, run "Deploy database to staging" from
`main` (plan, then apply, project `kpudeppgokpjhvaqrprn`, approve the
environment), then redeploy post-media to staging before `focus_areas` or
`member_preferences` is switched on.

The staging database workflow runs only from `main`, and the staging
environment releases its secret only to `main`. So the staging database
cannot move without a merge to `main`, and **that merge deploys the frontend
to app.splitpost.ca**. Members would get the inert round 1 and 2 client
modules (switches off; the compatibility sweep shows they are harmless against
today's Production database) and the live publishing refinement. The member
Production database is untouched. Under the safeguards this is a Production
deployment, so it is held for your authorization.

Alternatives if you prefer not to ship to app.splitpost.ca yet:

* **Frontend only on staging:** move the `staging` branch to B without `main`.
  It breaks the "merged main only" rule for staging, so it needs your word; the
  staging database would not get the ten migrations, so the new features
  would not work there.
* **Allow a staging branch in the workflow:** a change to the staging workflow
  and the staging environment's branch rule so the database can deploy from
  `staging`. It is a change to a protection mechanism and so is yours; I can
  prepare it as a pull request for your review.

## 4. Updated critical path and provisional schedule

Scenario B (12) stays the recommendation, with the pilot provisionally
**Feb 1, 2027** (D08, as you directed). The loyalty engine is now built and
integrated, so the Dec 18 "engine on staging" milestone depends only on the
staging action above. Assessment:

| Milestone | Date | Dependency |
|---|---|---|
| Staging action authorized | by Dec 10 | section 3 |
| Integrated release on staging, switches on one at a time | Dec 11 to 18 | post-media redeploy first |
| Tester loyalty run and usability test (06 R11) | Dec 18 to Jan 22 | L10 |
| AI evaluation on staging | after D03 and P3 | provider terms in writing by Jan 15 |
| Policies to counsel, published by you | Jan 4 to 27 | D07 |
| Out of order release of the official account migration 20261225000000 | before the Production release | built in January, your authorization |
| Your acceptance on staging, then Production release with switches off | Jan 25 to 29 | your authorization |
| Pilot | about Feb 1 | activation of each switch |

New on the path: the member Production release needs 20261225000000, which is
older than migrations already there. The out of order release (17 section 2.4)
is not built; I will build and test it in January. It does not move Feb 1 if
started by Jan 11.

## 5. Founder decisions, consolidated

Each is reversible unless noted. Recommendations in brackets.

**Release**
1. The staging action in section 3 (merge B to `main`), or one of the two
   alternatives.
2. Timing of the member Production release and the out of order unit with
   20261225000000.

**Loyalty (06 R14)**
3. L1 EB2 as the earning structure [EB2; EB1 kept by configuration].
4. L2 floating valuation only, never a fixed value [yes].
5. L3 Boost after 1 credited week, Boost Plus after 4.
6. L4 grace rules; L5 the 14 day cooldown with safety exceptions.
7. L6 emergency governance: who may pause earning, thresholds, and your notice
   (reserved to you).
8. L7 three state Boost status replacing the six levels in member view.
9. L8 replacing the 2,500 lifetime threshold when the economy returns.
10. L9 values after staging telemetry; L10 the usability test protocol.
11. Which signal kinds count as "strong" for a hold, and that settled legacy
    points stay in the one balance [yes].

**Taxonomy and preferences (03, 04, A2)**
12. Who reviews the 149 pending mappings and how (per mapping, with reason).
13. The "ask" content purpose; whether "Trust and intimacy" and cultural
    community are in the pilot.
14. P18: the opt in wording `observed-signal-v1`, and whether withheld
    sensitive topics are hidden from the creator too [as built: high
    sensitivity topics are only counted in the creator's summary, never
    named; the creator can still review each own post's labels].
15. Consent wording for counsel review.

**Classification (13, 15)**
16. D03: Claude Haiku 5.5, text only, caps $20 a month and $3 a day, shadow
    mode, the acceptance criteria and the 200 post evaluation (about $2).
17. P3: provider retention and training terms in writing.
18. Hybrid outcomes approval and the eligibility thresholds (elig-0.1) and
    proposal limits (prop-0.1).

**Discover (16 section 12)**
19. D-1 to D-9, chiefly D-1 the ranking logic and D-2 the dr-0.1 values
    [evaluate first], and D-7 `goal_discover` as the governing switch.

**Previews (08)**
20. Wording: "Learn and explore"; "weekly" versus a cadence phrase; showing
    the next slot date on every Clique removal; chip text; "last week".

**Publishing**
21. Your five acceptance checks on staging (rows 77 to 81), especially row 80
    on a phone.

## 6. Known gaps (from 18 section 7)

post-media redeploy before two switches; `classify-posts` not deployable to
staging by the current script; Discover member settings not yet in the
member's own data copy; rollback tests need an account in the database; every
configuration value illustrative and unapproved.
