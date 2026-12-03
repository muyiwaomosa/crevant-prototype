# SP-MVP-EXT-001: integrated status, round 3 (28)

Branch `claude/ext-integration-3`, from `claude/ext-integration-2` (2b255e0,
integrated head B 020faff). **Integrated head: 08517e3** (the only later commit records this hash; nothing else differs). Promotion branch for
staging: `claude/ext-integration-3-promote` (parent: the current `staging`
tip 426dd9d; tree: exactly this branch's head), which **supersedes**
`claude/ext-staging-release-promote` (c62985f).

Nothing here touched `main`, `staging`, member Production, Vercel, a hosted
database, GitHub settings, a GitHub workflow or a paid API. Every result comes
from local stacks with their own project ids and ports (`int3-ext` +3700,
`int3-pub` +4100, `int3-compat` +5600, `int3-oor` +5600) and a throwaway
PostgreSQL 16 (`int3-pg`, port 56532).

## 1. What is merged

In this order, conflicts resolved by keeping every side's entries and
recounting from the merged code:

| Merge | Head | What it brings |
| --- | --- | --- |
| T, taxonomy review and privacy | 05407bb | 20270112000000: delegated review of standard mappings behind `taxonomy_delegated_review` (off), express consent for any high sensitivity focus area whatever its life area, Discover settings on the deletion register and in the member's access copy (`app_my_personalisation_copy`), the 149 pending mappings in 11 review batches (25-TAXONOMY-REVIEW-BATCHES.md), consent wording for counsel (24-CONSENT-WORDING.md), the Ask purpose active with the wording "Asking for ideas or help" |
| L, loyalty structure and integrity | b0e303d | 20270113000000: three-state Boost statuses (Connected, Boost, Boost Plus) replacing the six levels in the member UI behind `clique_loyalty`, consistency resting on earlier qualified readings, guarded safety exceptions to the 14 day cooldown, founder or delegated emergency controls with review dates, review hold expiry (hand run), integrity signals for review (22-INTEGRITY-SIGNALS.md) |
| A, AI classification evaluation | 0ab3b91 | 20270114000000: the gate refuses an external provider without prices (`prices_not_set`), the worker charges worst case on uncertain attempts; the 200 post evaluation set and stand-in harness (`scripts/ai-eval`, `docs/sp-mvp-ext-001/ai-eval/`). Its readiness doc collided with T's 25 and is now **27-AI-ACTIVATION-READINESS.md**, every reference fixed |
| O, official account release | 2429a05 | The out of order release procedure for 20261225000000, its rehearsal and proposed workflow (26-OFFICIAL-ACCOUNT-RELEASE.md); no migration |
| R, independent staging release | eb112c4 | Staging workflows run only from the protected `staging` branch, `deploy.mjs` deploys classify-posts to staging only and checks post-media before switches, docs 20 and 21; O's out of order workflow; no migration |

Shared files recounted: `members-held-migrations.txt` and the held list in
`scripts/members-workflows.test.mjs` (13 SP-MVP-EXT migrations held, 18 in
all); `members-checks.txt` (075 to 080); `approved-migrations.sha256` (74,
20270112000000 regenerated after the reconciliations below);
`config/rpc-ahead-of-production.json` (42 functions ahead of Production,
each allowlisted with its fallback); member access check 070: **306 member
functions refuse without pilot access, 308 for visitors** (301 and 303 plus
T's five; L and A add no member function); the rollback chain (14, 13, 12,
then 11 down); `heldDependencies()` pins.

## 2. Reconciliations

* **a. Every switch in the last `app_features`.** Round 3 creates one switch,
  `taxonomy_delegated_review`. The last definition was in 20270110000000,
  which is released to staging candidates and was not edited. It is now
  redefined in **20270112000000** (section 6), naming all twelve switches.
  Why T's migration rather than A's newer one: it is the migration that
  creates the switch (17 section 3's rule), and putting it in 20270114000000
  would have tied the fail closed gate to every switch's migration, growing
  its release unit from B2's classification unit to everything; T already
  needed most of it. Guard R1 to R4 pass (only held migrations are
  redefined, by a newer held one). Check 077 asserts the twelve; T's staging
  rollback restores 20270110000000's definition byte for byte (tested by
  md5 against the migration file).
* **b. Discover and consent (defect found by T).** `discover.member_targets`
  expanded a whole life area or domain to every aspiration beneath it, so
  approving T-B03 would have offered "Connect with my cultural community"
  to members who chose Community without consent. Fixed in 20270112000000
  (section 7): an aspiration that needs express consent (high, or under a
  high domain) is reached only while the member holds an active consent to
  its life area, whether chosen directly or through a broader selection,
  read through a new guarded reader `discover.focus_consents` (focus_areas
  on, not paused, active consent; server only; allowlisted in check 060,
  asserted in 077). Test 590 section 7: on a fixture where the cultural
  aspiration is the only route to one topic and every mapping on it is
  active (fixture only), choosing Community or Belonging never offers it,
  consent does, withdrawal ends it, and a consent-less selection of the
  aspiration itself is not served. **No mapping was approved.**
* **c. Held closure.** Pinned and tested (17 section 00.1): T needs nine of
  the ten (closure: all ten plus 20261225000000), L needs 20261225000000,
  20270106000000, 20270110000000, A needs 20270105000000 and
  20270109000000. Tests: each round 3 migration on the ten plus the
  official account is a unit; A with B2's unit is a unit; T alone is
  refused.
* **d. Journeys.** `mvp-ext-journey.sh` now covers T (Ask in member wording
  and offered to the classifier; cultural community consent, Community
  choosing no aspiration; the Discover settings in the access copy and on
  the deletion register, owner only) and A (caps of zero stop the stand-in
  before any call; an external provider without prices is refused and never
  asked; caps back, one call), keeps L's cases, and restores every setting.
* **Found in integration.** T made `pur.ask` active, which broke two of A's
  evaluation tests that assumed it proposed; fixed (an unknown id now stands
  in; the snapshot now offers Ask). The v1 evaluation set still labels
  questions `pur.connect` with `asks` true: relabel before the run (27).
  A deploy test raced on its fake endpoint's port file under load (an empty
  or late file); the port is now written atomically and awaited up to 60 s.
  L's and A's rollback tests pointed at the Discover ranking as the next
  older rollback; they now chain 14, 13, 12.

## 3. Switches (all created off)

| Switch | Migration | Gates |
| --- | --- | --- |
| focus_areas | 20270104100000 | member focus areas |
| creator_profiles | 20270104200000 | declared creator profiles |
| content_classification | 20270105000000 | the classification queue and labels |
| reading_sessions | 20270106000000 | reading qualifications |
| member_preferences | 20270108000000 | introduction, priorities, generous limits |
| observed_summary_consent | 20270108000000 | offering the P18 opt-in |
| label_proposals | 20270109000000 | creator label proposals |
| classification_outcomes | 20270109000000 | direct outcomes and capabilities |
| classification_real_provider | 20270109000000 | an external provider (caps, shadow mode, prices) |
| clique_loyalty | 20270110000000 | loyalty awards, Boost statuses (L) |
| goal_discover | 20270111000000 | the "For you" ranking |
| taxonomy_delegated_review | 20270112000000 | delegated review of standard mappings |

All twelve named by the last `app_features` (20270112000000).

## 4. Held set and closure

Thirteen held for member Production, 20270104000000 to 20270114000000, plus
the older 20261223000000 to 20261227000000. Closure and units:
17-HELD-RELEASE-PLAN.md section 00. Staging receives all thirteen in one
push; member Production still needs the official account out of order
(stream O's procedure) for everything but A.

## 5. Evidence

| Suite | Result |
| --- | --- |
| `tsc -b` | passed |
| Vitest | 1594 passed, 3 skipped (76 files, 1 skipped) |
| `node --test scripts/*.test.mjs` | 493 passed (after the fixes above) |
| Taxonomy validators from `claude/sp-mvp-ext-001` (23c139f) against this branch's seeds | 47 of 48: the one failure asserts `pur.ask` is still proposed, which T changed by founder direction; with only that assertion updated, 48 of 48. Against the docs branch's own seeds, 48 of 48 |
| Loyalty simulation from 23c139f (same seeds) | 42 passed |
| `test-guards.sh` | 158 passed |
| `check-rpc-compat.mjs`, `check-approved-migrations.sh` | passed (42 ahead, allowlisted; 74 approved and unchanged) |
| `members-workflow-test.sh` | 101 passed |
| `scripts/db/test.sh`, fresh PostgreSQL 16 | passed: 74 migrations, 79 shared checks, 81 local test files (1105 PASS notices), concurrency tests |
| `integration.sh` | 135 passed |
| `rollback-test.sh`, full chain | 240 passed, 0 failed (classification fail closed 12, loyalty structure 16, taxonomy review 16) |
| `production-schema-compat.sh` | 136 of 136 |
| O's out of order rehearsal (`members-out-of-order-release-test.sh`) | 53 passed |
| Staging dry run (17 section 00.2) | 61 recorded; gate false; 57 checks before; the thirteen planned and pushed with CLI 2.122.1; 79 checks after; 74 and 74; twelve switches off; no grants |
| `mvp-ext-journey.sh`, twice on the same stack | 26 plus 44 passed, both runs |
| `publishing-journey.sh` | 57 passed |

## 6. Known gaps

* **post-media** must be redeployed to staging before `focus_areas` or
  `member_preferences` is on, and before any member turns behavioural
  Discover off there it must also report `discover_settings` (T's kind);
  `post-media-ready.mjs` checks `focus_areas` and `creator_signals` only.
* **The evaluation set** labels questions `pur.connect`; relabel to `pur.ask`
  before the 200 post run.
* **The docs branch's taxonomy test** still asserts Ask is proposed (update
  on `claude/sp-mvp-ext-001`).
* **21's acceptance rows** do not yet exercise T's delegated review (it stays
  off) or the consent wording (awaiting counsel).
* **Rolling back T alone** out of order (with L or A still applied) is
  refused by design; the chain is 14, 13, 12.
* The deploy test flake R saw was not reproduced here (six parallel runs and
  the full suite passed); the race found by reading is fixed.
* Every value stays illustrative and unapproved (loyalty-v0, loyalty-eb2,
  elig-0.1, prop-0.1, dr-0.1, the evaluation thresholds).

## 7. Decisions that remain the founder's

1. Gate 1 and Gate 2 of 20-STAGING-RELEASE-STRUCTURE.md: the CI-only PR to
   `main`, the ruleset and environments, then the PR from
   `claude/ext-integration-3-promote` into `staging` and the database run.
2. The 149 pending mappings (11 batches, none delegable) and whether to turn
   on `taxonomy_delegated_review` and appoint a delegate; T-B03 can now be
   decided without the Discover precondition.
3. The P18 and consent wording, after counsel (24).
4. A loyalty configuration, its budgets, the 14 day cooldown, emergency
   thresholds and the integrity signal combinations (22).
5. Paid classification: model, prices, retention terms, acceptance criteria
   (27); `classification_real_provider` stays off.
6. Discover ranking parameters and `goal_discover`.
7. The member Production release, its unit and timing, and the out of order
   release of 20261225000000 (26).
