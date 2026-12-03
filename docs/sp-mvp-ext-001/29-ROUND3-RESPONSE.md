# SP-MVP-EXT-001 round 3: response to the consolidated founder direction (29)

Dec 3, 2026. Prepared under delegated implementation authority in answer to
`SP-MVP-EXT-001-direction-dec3c.md`. Nothing here is a founder approval.
Nothing touched `main`, `staging`, Vercel, a hosted database, GitHub settings
or a paid API. Production is unchanged; thirteen migrations are held, twelve
switches are off, rewards stay paused, registration stays closed.

Integrated head: `claude/ext-integration-3` 08517e3 (docs tip d4d7433),
evidence in 28.

## 1. Independent staging deployment: the protection changes

Full detail and exact clicks: 20-STAGING-RELEASE-STRUCTURE.md.

* **Ruleset on `staging`**: pull request required, squash only, all six CI
  checks required and up to date, signed commits, linear history, no force
  push, no deletion, empty bypass list.
* **`staging` environment**: deployment branch `staging` only; you as required
  reviewer; no admin bypass.
* **Production environments and the six Production workflows**: unchanged
  (empty diff against `main`).
* **A gate in every staging job, before any secret**: refuses unless the run is
  on `refs/heads/staging`, the ruleset is live, the commit is the current tip
  and a GitHub-signed pull request merge, and the target is the staging
  project and neither Production project.
* **Edge Functions**: post-media and classify-posts deploy to staging only,
  with the same gate; classify-posts uses the stand-in provider and no key;
  post-media must be proven current before `focus_areas` or
  `member_preferences` is switched on.
* **Proof that Production does not change**: the member app built from `main`
  271fdf5 and from the CI-only branch is byte identical (80 files, one
  manifest hash).

Threat review against your six properties: 20 section 7. Residual risk: you
are the only reviewer, so two-factor authentication on GitHub and Supabase is
the control against account takeover.

## 2. Exact founder actions, as few gates as possible

| Gate | When | What you do | Time |
|---|---|---|---|
| **1. Structure** | now | Merge the CI-only PR from `claude/ext-staging-release-ci` (workflows and scripts only); apply the ruleset and environment settings (20 section 2) | about 15 min |
| **2. Staging release** | right after | Squash-merge the PR from `claude/ext-integration-3-promote` into `staging`; run "Deploy database to staging" plan then apply; deploy and verify post-media and classify-posts (20 section 5) | about 20 min |
| **3. Staging review decisions** | during staging, by about Jan 8 | Mapping batches (all 149 come to you, 11 batches); cultural community tier; whether to appoint a mapping delegate; P18 and consent wording to counsel | sessions of about 30 min |
| **4. Values and paid evaluation** | about Jan 22 | Loyalty values, cooldown, integrity signal combinations and emergency thresholds; Discover parameters; the AI evaluation run on staging (about $0.09, at most $0.42) once the provider terms arrive in writing | one session |
| **5. Production** | Jan 25 to 29 | Staging acceptance; policies published; the out of order official account release; the member Production release; activation one switch at a time | per the release plan |

Gates 1 and 2 can be authorized together as one decision:
**"Establish the protected staging structure and release integrated head
08517e3 to staging."**

## 3. Staging readiness

Ready, subject to Gates 1 and 2:

* **Integration.** All thirteen held migrations are integrated, with every
  gate green (28): Vitest 1,594, node 493, guards 158, database suite 74
  migrations and 79 checks, rollback chain 240, Production compatibility 136
  of 136, journeys 26 plus 44 twice, publishing 57 of 57, out of order
  rehearsal 53.
* **Staging dry run.** Exactly the thirteen are applied; 79 checks pass after;
  twelve switches stay off.
* **Blockers resolved.** classify-posts can now deploy to staging; post-media
  ordering is enforced; Discover settings are in the member's export.
* **Acceptance plan.** It covers every item in your section 9, including
  publishing rows 77 to 81 and mobile, with controlled test accounts and
  simulated economics (21).
* **Official account procedure.** Built and rehearsed now rather than in
  January (26).

Still open before or during staging:

* post-media must also report the `discover_settings` deletion kind before
  members can turn behavioural Discover off on staging. It is covered by the
  same redeploy at Gate 2.
* The synthetic evaluation set labels questions as Connect. Ask is now active,
  so those labels need updating before the evaluation run. Claude does this;
  it is not a founder item.
* One existing staging photo cleanup test also fails on untouched `main`. It
  is a pre-existing defect and will be fixed under the scope freeze.

## 4. Decisions that genuinely remain yours

1. Gates 1 and 2 (section 2).
2. The 149 pending mappings. None can be delegated, because every one touches
   elevated or high sensitivity (25).
3. Whether cultural community moves from elevated to high. While it is
   elevated, it can appear in an opted-in creator's summary.
4. Whether to appoint a mapping review delegate.
5. P18 and consent wording after counsel (24). Three gaps are flagged: the
   phrase "deletes the summary" is misleading, the Discover activity setting
   has no wording version, and the creator background consent has no wording.
6. Loyalty values, the 14 day cooldown, emergency thresholds and the strong
   signal combinations (22).
7. Economic implications E1 to E7 (23). A floating value is fundable, but
   under baseline assumptions it is worth under a cent a month per member;
   the simulated pilot tests recognition incentives (status, feedback), and
   23 section 11 sets what must be true for meaningful financial rewards
   later, which remain the long-term objective.
8. Paid classification activation (27). Provider terms are needed in writing
   first.
9. Discover ranking parameters and `goal_discover`.
10. The member Production release, its timing, and the out of order release
    of 20261225000000 (26).

## 5. Critical path and schedule (Feb 1, 2027 provisional)

| Milestone | Date | Depends on |
|---|---|---|
| Gates 1 and 2 | by Dec 10 | your authorization |
| Switches on in staging, one at a time | Dec 11 to 18 | post-media first |
| Tester loyalty run and usability test | Dec 18 to Jan 22 | Gate 2 |
| Mapping review sessions; consent wording to counsel | Dec 15 to Jan 8 | Gate 3 |
| Provider terms in writing; AI evaluation on staging | by Jan 15 | Gate 4 |
| Values decided | about Jan 22 | staging telemetry |
| Policies published | by Jan 27 | counsel |
| Staging acceptance; Production release with the out of order unit | Jan 25 to 29 | Gate 5 |
| Pilot | about Feb 1 | activation |

**What changed.** The official account procedure is off the critical path, so
it no longer needs a January build. The staging mechanism is resolved without
a Production deploy.

**The longest chains now.**

* The tester loyalty run, which starts only once Gate 2 is done.
* The mapping review. All 149 mappings need you, so I recommend reviewing the
  batches the pilot cohort needs first and deferring the rest.
* Counsel's review of the consent wording.

If Gates 1 and 2 slip past Dec 10, each week of delay moves the pilot by
about a week, unless the tester run is shortened.

**Scope freeze.** No new product workstreams. Work continues on defects,
approved refinements and release readiness only.
