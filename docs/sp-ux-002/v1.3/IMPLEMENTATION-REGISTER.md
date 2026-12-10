# SP-UX-002 v1.3 · Implementation register

**Status: SP-UX-002 v1.3 — Engagement & Experience Update · Planning complete. Design approved. Baselined. In development (isolated, since December 9). No Production deployment authorized.**

Note: an earlier deliverable named "SP-UX-002 Value-first welcome and tailored first steps" (PR #130) used the same name. This register covers only SP-UX-002 v1.3, the Engagement & Experience Update.

## Entries

| Date | Entry | Evidence | Authorized by |
|---|---|---|---|
| 2026-12-09 | Review pack (D1 to D5) and integrated prototype submitted | [README.md](README.md), commit 7893ec1 | |
| 2026-12-09 | Founder decisions, first round; decision register created; governance notes R1 to R3 added | [00-DECISION-REGISTER.md](00-DECISION-REGISTER.md), commit 9d2ff98 | Founder |
| 2026-12-09 | Founder proposed final decisions; final approval pack prepared | [06-FINAL-APPROVAL-PACK.md](06-FINAL-APPROVAL-PACK.md), commit 406c336 | Founder |
| 2026-12-09 | **Formal planning approval of all seven pack items**, with amendment P1 (immediate privacy enforcement). Taxonomy, prototype, technical impact, plan and traceability baselined; visual evidence preserved | [register](00-DECISION-REGISTER.md#formal-planning-approval-december-9-2026), [baseline/](baseline/README.md), [07-TRACEABILITY.md](07-TRACEABILITY.md), the commit that adds this entry | Founder |
| 2026-12-09 | **Development authorized**, commencement brought forward from December 14 to December 9, on six isolation conditions; isolation confirmed (below); schedule revised | [register](00-DECISION-REGISTER.md#revised-development-commencement-december-9-2026), [05 calendar](05-IMPLEMENTATION-PLAN.md#calendar-toronto) | Founder |
| 2026-12-09 | S1 groundwork part 1, S2 post and views and S3 navigation, header and profile built and integrated in `claude/sp-ux-002-v1.3-dev`; migration 20270126000000 held from member Production | Commits 1ecb8ba, 17907d0, e9dc489; local database suite, script tests, app tests and rollback test green | Claude, under development authorization |
| 2026-12-09 | **Expedited Delivery Directive**: readiness-driven releases; dates become planning targets; one integrated Staging and one acceptance session; Releases 1 and 2 to be reassessed for consolidation; week-one dependency to be reassessed and any change brought for authorization | [09-DELIVERY-UPDATE.md](09-DELIVERY-UPDATE.md) | Founder |
| 2026-12-10 | **Staging acceptance**: v1.3 on Staging (PRs 278 to 281); founder Staging SQL 01 and 02 accepted; Community Champions technical acceptance **formally closed by the founder**, including the four immediate privacy enforcement requirements and the copy correction; twelve hosted journeys and the 17-screen visual comparison complete; founder acceptance pack prepared | [12-FOUNDER-ACCEPTANCE-PACK.md](12-FOUNDER-ACCEPTANCE-PACK.md); staging-acceptance runs 48564506301, 48573195017, 48589572299; evidence kept privately | Founder (Staging authorization of Dec 10); Claude under it |
| 2026-12-10 | **Founder acceptance corrections FA-01 to FA-05** on Staging: PRs 282, 283 and 284 merged (six checks green each); final hosted run 48632449527: FA-01 to FA-04 and the video media order pass on mobile and desktop; mobile journeys all pass; desktop J8 and J11 hit the Home timeout (monitored). Read-only Staging diagnostic 06: no locks. Staging video switch on for the check (founder SQL 04) | [pack §8](12-FOUNDER-ACCEPTANCE-PACK.md#8-founder-acceptance-corrections-fa-01-to-fa-05-december-10) | Founder (Staging corrections and testing only) |
| 2026-12-10 | **Staging compute upgrade, Nano to Micro (founder), and re-verification**: connectivity and the five scheduled jobs verified (run 48643589446, read only); hosted runs 48643881005, 48645015610 and 48654284877 (final, every row passed) on the same commit as the Nano baseline: no Home timeouts (7 in the three Nano runs), desktop pass about 80 s (was about 240 s); FA-01 to FA-05 and video publishing pass at both sizes. PR 285 (test only): the FA row waits for the feedback icon. Media cleanup and the ~35 Home calls assessed: neither needs a change before Dec 14 | [pack §8.4](12-FOUNDER-ACCEPTANCE-PACK.md#84-after-the-staging-compute-upgrade-nano-to-micro-december-10-evening), [release plan §6.5](11-PRODUCTION-RELEASE-PLAN.md#65-final-readiness-assessment-after-the-staging-compute-upgrade-december-10-late-evening) | Founder (Staging upgrade, re-verification without intermediate approvals) |

## Development authorization, December 9, 2026

Development authorization is not Production deployment authorization. Gate 4 takes priority on any conflict.

| Condition | How it is met (checked December 9 before any code was written) |
|---|---|
| Dedicated, isolated branch | `claude/sp-ux-002-v1.3-dev`, created from `origin/main` at 9428482 in a separate git worktree, with no upstream tracking of main. It does not contain the Gate 4 branch `claude/opening-posts` (62 commits, including the Gate 4 media and opener work), and that checkout is not touched. Planning documents stay on `claude/opening-posts`, where the baseline was recorded |
| Gate 4 and pilot launch unaffected | No Gate 4 file, script, workflow or Production setting is changed. Development pauses whenever Gate 4 needs attention on December 10 and 11 |
| No changes to Production | Every deploy and Production workflow in `.github/workflows` is manual (`workflow_dispatch`) and none is run. CI (`ci.yml`) runs only on pull requests and pushes to main; no pull request is opened during development without your request. Pushing the branch builds a protected Vercel Preview of `splitpost-app`, as every pushed branch already does; a Preview never reaches `app.splitpost.ca` and is never promoted. Migrations run only on a local Supabase inside this session's container |
| No unapproved migrations, activations or policy publications | New migrations exist only as files in the branch and are applied only to the local database. New features are behind switches that default off. Policy drafts are not published |
| No additional spending | Local Supabase runs in Docker in this container; the Supabase CLI is the version CI pins (2.122.1), installed outside the repository. Vercel Preview builds are within the existing plan. No paid service, credit or account is added |
| Scope and visual baseline unchanged | Work follows [05](05-IMPLEMENTATION-PLAN.md) streams S1 to S7 and [07-TRACEABILITY.md](07-TRACEABILITY.md); member-facing screens are compared with [baseline/](baseline/README.md) before acceptance |

## Implementation

Development in progress in `claude/sp-ux-002-v1.3-dev` from December 9. No Production configuration, feature activation, deployment, policy publication, member re-acceptance, economic rule activation or spending has occurred. Each stream and release is recorded here with its acceptance evidence against [07-TRACEABILITY.md](07-TRACEABILITY.md).

### December 10, 2026: development complete

All seven streams (S1 to S7) built and integrated; six held migrations, each with a guarded Staging rollback and a rollback test run newest first. An acceptance audit against 07-TRACEABILITY.md found gaps in AC-2.2-1, 2.2-2, 3.4-2, 3.5-3, 4.1-2, 5-1 to 5-4, 6-4, 8-2, 10-2 and 10-3; all were closed with tests. Integration corrections: recognition excluded from the Connection Score (S6); hand-set "recognised" status refused (S1); no high-sensitivity popular suggestions (S5). Staging runbook and journey acceptance checklist: [10-STAGING-READINESS.md](10-STAGING-READINESS.md).

Open items for the founder: follower counts in the desktop Creators to Discover card (the prototype shows them; creator cards carry none, so it shows the creator's topic or "New creator"); the creator-facing follow source label "Home suggestions"; a founder screen for held Champions weeks (SQL only for now); the 52 px offset of the video view count; deleting the retired PostTile component.


December 10, 2026, retired topics in My Interests (founder decision of December 10): a retired (deprecated) topic a member already holds is kept when they save My Interests and removed only when they remove it or pick its replacement; a retired topic they do not hold can't be chosen, and post labels still refuse retired topics. My Interests shows it marked "No longer offered" with its replacement (ux13_my_interests). A save while an older taxonomy is active again keeps interests that version doesn't have. Changed in place in held migration 20270126300000 (app_my_interests, app_set_my_interests; sha256 updated; the Staging rollback is unchanged). Regression tests: supabase/tests-local/800, scripts/db/taxonomy-v03-load-test.sh (after tx-0.3 activation, rollback and roll forward), src/app/ux13Topics.test.tsx. See [taxonomy/TX-0.3-LOAD.md](taxonomy/TX-0.3-LOAD.md).
