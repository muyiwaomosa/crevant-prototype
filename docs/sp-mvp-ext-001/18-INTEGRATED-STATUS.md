# SP-MVP-EXT-001: integrated status (18)

Branch `claude/ext-integration-2`, from `claude/ext-integration` (8d76188).
Nothing here touched `main`, staging, member Production, Vercel, a hosted
database, a GitHub workflow or a paid API. Every result comes from local
stacks with their own project ids and ports (`int2-ext` +3100, `int2-pub`
+3200, `int2-compat` +3300) and a throwaway PostgreSQL 16 (`int2-pg`).

## 1. What is integrated

Merged in order, conflicts resolved by keeping every entry of every side and
recounting from the merged code:

| Merge | Head | What it built |
| --- | --- | --- |
| Held guard | 361e58c | Hold rules R1 to R4 (`scripts/db/members-held-guard.mjs`), any age, names from pieces, columns, switch values, reviewed redefinitions, static constraint rewrites; `heldDependencies()`; the held release plan (17) |
| A2 member preferences | dcbbbe5 | 20270108000000: taxonomy v0.2 structure (intention types, mapping strength, context, review status; high sensitivity waits for a human reviewer and is stored unserved), the optional introduction, at most three priorities, generous limits behind `member_preferences`, creator profile privacy, the P18 opt-in history and `signals.observed_summary_allowed(uuid)` behind `observed_summary_consent` |
| B2 classification corrections | 52d6573 | 20270109000000: creator label proposals (rate limits, founder decision, history), the meaningful-content eligibility rule before any provider call, direct and derived outcomes and capabilities, the real provider gate, the D03 provider package (15) |
| C2 Clique loyalty engine | a0a7c5f | 20270110000000: the configurable two-component engine (base and bonus), loyalty-v0 in force and loyalty-eb2 expressible (neither approved), corroborated integrity holds, emergency earning pauses, one balance over the legacy and loyalty ledgers with reconciliation, the inert loyalty client |
| D Discover ranking | 49fffd4 | 20270111000000: the intentional "For you" ranking (contextual relevance, priorities, sensitive separation, cold start, P18 gating, no popularity or points), the founder's versioned parameters dr-0.1 (unapproved) |
| SP-UX-002 publishing refinement | 7eb5056 | App-level publishing store, one publish at a time, founder checks a to e (STAGING-ACCEPTANCE rows 77 to 81), the 57 check publishing journey. Its head had not moved at the end |

Shared files resolved: checks 005, 011, 063, 065, 066, 070; the member surface
audit; `approved-migrations.sha256`; the held lists and `members-checks.txt`
(067 to 074); `config/rpc-ahead-of-production.json` (41 functions ahead of
Production, each with its fallback); `src/app/api.ts`;
`docs/STAGING-ACCEPTANCE.md`. Member access check 070: 301 member functions
refuse without pilot access, 303 for visitors (272/274 plus A2 5, B2 7, C2 10,
D 7).

## 2. Reconciliations (integration 2)

* **a. `app_features` names every switch.** The last definition
  (20270110000000, unapplied, edited in place, sha regenerated) names all
  eleven: focus_areas, creator_profiles, content_classification,
  reading_sessions, member_preferences, observed_summary_consent,
  label_proposals, classification_outcomes, classification_real_provider,
  clique_loyalty, goal_discover (check 071). `api.ts` reads them all.
* **b. Discover uses A2's P18 answer.** `discover.creator_observed_opt_in`
  calls `signals.observed_summary_allowed(c)`; the stand-in
  `social.creator_observed_opted_in` is gone (checks 073, 570).
* **c. The most protective tier.** `app_observed_creator_profile` takes each
  post's highest sensitivity over all its live labels (an unknown id counts
  as high): a topic is counted only on posts below high, and a standard topic
  on a post that also carries a high-sensitivity label is not counted (545
  section 3b).
* **d. The EB2 weekly boost is its own Points activity entry.** Decision: the
  periodic consistency bonus is paid with the member's first eligible post of
  the week but shown as a separate entry, explanation key
  `weekly_points_boost`, text "Points boost: you kept up with <creator> last
  week", with `triggered_by` naming the post; that post keeps its own base
  entry. Reason: EB2's weekly bonus rewards keeping up with a creator over
  the week, not one post; showing it inside the post's entry would suggest
  that post earned more. Balances are unchanged (both rows
  were always separate ledger rows). Vitest and the journey cover it.
* **e. Taxonomy v0.2 on the integrated stack.** tx-0.2 loads 607 listed
  mappings (99 pending human review), 736 in all (149 pending: 99 declared
  plus 50 structural relations touching high-sensitivity nodes), 586 served
  (`taxonomy-v02-load-test.sh`). Found in integration: B2's capability and
  derived-candidate reads and D's explores, leads_to, needs and maps_to joins
  read every mapping, so pending ones were served. Both now use only mappings
  in use (`proposed_active` or reviewed `active`); 570 section 7b proves a
  pending mapping is never used.
* **Also found**: the held guard refused A2's change history action `review`
  (R2: 20261231800000 had added that value). Renamed `mapping_review` in A2's
  migration, checks and rollback. Check 008 (A2's edit) failed wherever the
  held taxonomy is absent, so every member Production run would have stopped
  (38 failures in `members-workflow-test.sh`); fixed through EXECUTE. Stream D
  had no staging rollback: `staging-rollback-discover-ranking.sql` and its
  test were added at the head of the chain.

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
| classification_real_provider | 20270109000000 | an external provider (with caps and shadow mode) |
| clique_loyalty | 20270110000000 | loyalty awards |
| goal_discover | 20270111000000 | the "For you" ranking |
| taxonomy_delegated_review | 20270112000000 | delegated review of standard mappings (round 3, stream T) |

## 4. Migrations held

All ten, 20270104000000 to 20270111000000, held for member Production (and round 3's 20270112000000, stream T, which needs 20270104000000 to 20270104200000, 20270108000000 and 20270111000000); their
dependency closure (with the official account 20261225000000 for round 2) and
the release units are in 17-HELD-RELEASE-PLAN.md section 0.1.

## 5. Test evidence

| Suite | Result |
| --- | --- |
| `tsc -b` | passed |
| Vitest | 1559 passed, 3 skipped (73 files) |
| `node --test scripts/*.test.mjs` | 353 passed |
| Taxonomy validators (`scripts/taxonomy/*.test.mjs`, from `claude/sp-mvp-ext-001` against this branch's identical seeds) | 48 passed |
| Loyalty simulation (`scripts/loyalty-sim/*.test.mjs`, same branch) | 35 passed |
| `test-guards.sh` | 154 passed |
| `check-rpc-compat.mjs`, `check-approved-migrations.sh` | passed (41 ahead, allowlisted; 71 approved) |
| `members-workflow-test.sh` | 101 passed |
| `scripts/db/test.sh`, fresh PostgreSQL 16 | passed: 71 migrations, 73 shared checks, 156 local test files (1071 PASS notices), concurrency tests |
| `rollback-test.sh`, full chain | 231 passed, 0 failed (Discover ranking 15, Clique loyalty 17, classification corrections 15, member preferences 16) |
| `production-schema-compat.sh` | 136 of 136 |
| Staging dry run (17 section 7) | 10 pushed with CLI 2.122.1; 57 checks before, 73 after |
| `publishing-journey.sh` | 57 passed |
| `mvp-ext-journey.sh` | 26 plus 34 passed, twice in a row on the same stack |

## 6. The journey

`scripts/e2e/mvp-ext-journey.sh` (driver `mvp-ext-journey.mjs`) on a fresh
local stack: the round 2 switches off, then the original intelligence journey
(its 26 checks expect a reading qualification to award nothing, true while
`clique_loyalty` is off), then every switch on and the round 2 checks. It
puts back what it changed (switches off, loyalty-v0, no emergency control,
shadow mode, proposal limits; its Discover posts deleted), so it repeats.

```
Round 2 switches off (member_preferences, observed_summary_consent, label_proposals, classification_outcomes, classification_real_provider, clique_loyalty, goal_discover); loyalty-v0 in force; no emergency control
Intelligence journey, run d4ab999b
PASS  the loader builds a payload from the draft seed
PASS  release tx-0.2 active; the classifier snapshot has its topics, purposes, problems and perspectives
PASS  app_features names every switch, all on
PASS  a high-sensitivity focus area is refused without consent
PASS  with consent, the member records focus areas (relationships, a marriage goal, career)
PASS  the creator declares purposes, subjects and a self-declared, unverified background
PASS  publishing enqueues one job per post
PASS  the worker classifies two posts with the stub; the no-text photo makes no provider call
PASS  growth post: topic career growth, problem career stagnation, purpose equip
PASS  birthday post: topic celebrations and no problem label
PASS  the no-text photo is unclassified (no_text), with no labels
PASS  labels are written in shadow mode
PASS  the creator can see their own post labels
PASS  Discover is identical before and after (2 and 2 posts)
PASS  ads matching and posts.topic are identical before and after
PASS  rewards (ledger, points, qualifications, economy events) are identical before and after
PASS  the creator sees an observed profile from their live posts (no problems)
PASS  the founder sees it, including shadow labels
PASS  another member cannot see it
PASS  the declared creator profile is unchanged
PASS  a small edit (one word added) does not re-enqueue
PASS  a material edit re-enqueues
PASS  after reclassification the old labels are replaced
PASS  deleting the birthday post removes its labels and jobs, and the observed profile drops it
PASS  reading the Clique post for the rule's time creates one qualification
PASS  and awards nothing (ledger, points, qualifications and economy events unchanged)
Intelligence journey: 26 passed, 0 failed
MVP-EXT journey, run 42549f7f
PASS  app_features names all 11 SP-MVP-EXT switches, all on locally
PASS  the optional introduction: two of the three choices, stored and in the member's own copy
PASS  no low limits: 6 interests and 4 posting topics are accepted with member_preferences on
PASS  a fourth current priority is refused
PASS  three priorities among four focus areas; the sensitive relationships dimension only after consent
PASS  the aspiration goal.career.advancement.develop (its outcome is served by prb.career_stagnation) is recorded as its id, with no problem
PASS  creator display choices: others see the subjects the creator showed, not the private purposes or description (not_displayable)
PASS  P18: the creator opts in (wording observed-signal-v1, recorded); the observed summary may be used as a signal
PASS  P18: withdrawing turns the signal off at once; the history keeps the opt-in and the withdrawal
PASS  an emoji-only post and a bare link stay unclassified (emoji_only, link_only) with no provider call
PASS  the meaningful post is classified with one stub call (classification_real_provider on changes nothing for the stub)
PASS  the creator proposes a topic for their own post (pending)
PASS  past the hourly limit a further proposal is refused (rate_limited)
PASS  the founder accepts it with a reason: one confirmed creator label
PASS  the proposal changed nothing in Discover (today's and For you), points, rewards, ads or the post's topic
PASS  tx-0.2 gives the member (a career aspiration as a priority, personal growth) the routes the checks use
PASS  the context rule: a shared capability topic counts beside a career anchor, never alone
PASS  the best matches come first, and no score reaches the member
PASS  cold start: the new creator's relevant post takes the fair-exposure place at position 5 ("New creator in ...")
PASS  P18 gating: a creator's observed topics count only while they are opted in
PASS  likes, saves, comments, a repost, follows and the points they earned (32) never move the order
PASS  priorities: career first while career is the priority, personal growth first once it is; neither is excluded
PASS  a qualified reading session is awarded at once: base 4 under loyalty-eb2 (local test, not approved)
PASS  one award per post: asking again answers the same award and adds nothing
PASS  the EB2 weekly boost (+4 from the second consistent week) is its own Points activity entry, "Points boost: you kept up with ... last week", beside the base entry of the post that triggered it
PASS  the 100 a week bonus budget is used up across 11 Boost Plus creators; base points continue (bonus used up, still earning base)
PASS  one balance: legacy confirmed plus loyalty confirmed, simulated and not redeemable; Points activity adds up to it
PASS  the founder's reconciliation: displayed total = legacy + loyalty, no double count
PASS  two creators in each other's Clique, flagged reciprocal and concentrated, earn with no hold (legitimate reciprocal)
PASS  a highly active genuine member (40 posts in a week, velocity flag) earns every base point with no hold (legitimate high volume)
PASS  corroborated signals (reciprocal, concentration and a referral lockstep) hold the awards for review: pending, not earned
PASS  the founder releases one held award (issued) and declines another (not confirmed), each with a reason
PASS  an emergency pause: the member sees earning paused; the view earns nothing and nothing is pending; confirmed points unchanged
PASS  Home is unchanged: the same chronological cards before, with every switch on, and with the round 2 switches off
MVP-EXT journey: 34 passed, 0 failed
```

Operator steps and fixtures in it are plain SQL, as in tests 560 and 570:
accounts, switches, the loyalty configuration and emergency controls, labels
Discover ranks by, and backdated posts and reading qualifications (weeks of
Clique history in one run). One loyalty case is a real reading session.

## 7. Known gaps

* **Member Production needs the official account.** Round 2's closure
  includes 20261225000000 (17 section 0.1), which is older than migrations
  already on member Production: releasing it is the out of order change of
  17 section 2.4, not built.
* **post-media first.** It must be redeployed (staging before `focus_areas` or
  `member_preferences` is on; member Production before release) to report the
  `focus_areas` and `creator_signals` deletion register kinds. Now enforced:
  `verify-functions.yml` checks the deployed commit, and
  `scripts/functions/post-media-ready.mjs live --switch` is the only path that
  prints the staging switch statement (20 and 21).
* **classify-posts**: resolved on `claude/ext-staging-release`. `deploy.mjs`
  deploys it to staging only (stand-in provider, no key needed), never to
  member Production (20-STAGING-RELEASE-STRUCTURE.md).
* **Staging releases** no longer need a merge to `main`: they run from the
  protected `staging` branch (20-STAGING-RELEASE-STRUCTURE.md).
* **Discover's `member_settings`** (behavioural opt-in, perspectives): in the
  member's access copy (`app_my_personalisation_copy`) and, when
  behavioural is turned off, on the deletion register (`discover_settings`)
  from 20270112000000. post-media must report that kind first.
* **Rolling back only C2** restores 20270106000000's `app_features`, which
  does not name A2's and B2's switches while those migrations remain
  (fail safe: the client reads a missing switch as off). The tested chain
  rolls back D first, so this arises only out of order.
* **Rollback tests need an account** in the database; on an empty one several
  refusal cases cannot be set up.
* The taxonomy validator and loyalty simulation tests live on
  `claude/sp-mvp-ext-001`, not on this branch.
* Every value is illustrative and unapproved: loyalty-v0 (in force),
  loyalty-eb2, eligibility elig-0.1, proposal limits prop-0.1, ranking dr-0.1.

## 8. Decisions the founder still owns

1. "Release integrated head B to staging" (17 section 6), which needs a merge
   to `main` and so ships the inert frontend to app.splitpost.ca.
2. Whether the staging frontend may move ahead of `main` (it would serve
   inert modules; 17 section 0.2).
3. D03: classification and a real provider (caps, provider, model).
4. A loyalty configuration to approve (EB2 or another), its budgets and
   emergency thresholds.
5. Discover ranking parameters (dr-0.1) and turning on `goal_discover`.
6. The eligibility thresholds and proposal limits.
7. The P18 wording (`observed-signal-v1`) and turning on
   `observed_summary_consent`; the human reviewers for the 149 pending
   mappings (11 batches, none delegable: 25-TAXONOMY-REVIEW-BATCHES.md) and
   the consent wording for counsel (24-CONSENT-WORDING.md).
8. The member Production release: its unit (with 20261225000000 and the out
   of order change) and its timing.

## 9. Round 3, stream L: loyalty structure and integrity governance

Branch `claude/ext-loyalty-r3` (from 2b255e0), migration 20270113000000,
held with C2 (it redefines C2's award path, so it is never released
without C2; `heldDependencies` pins it). Checks 075 and 076, tests-local
580, rollback `staging-rollback-loyalty-structure.sql` (restores the five C2
functions byte for byte) at the head of the rollback chain. Signals and
emergency governance: `22-INTEGRITY-SIGNALS.md`.

* The weekly consistency bonus rests only on qualified readings, before the
  triggering one, of eligible new Clique posts whose awards were not held,
  declined, refused or reversed. A late reading no longer pays the bonus for
  the week it credits.
* Safety exceptions to the 14 day cooldown must be contemporaneous, are
  voided by adding the creator back, and are capped (3 in 30 days, unapproved).
* loyalty-eb2 is the staging candidate, loyalty-v0 the fallback; the
  candidate needs `ops.set_loyalty_candidate_in_force` with the typed phrase.
* Emergency controls: founder or recorded delegate only, audited, a review
  date of at most 14 days (unapproved), then they lapse; review holds resolve
  on their due date.
* Behind `clique_loyalty`, the app shows Connected, Boost and Boost Plus per
  Clique creator instead of the six levels (My Split, Home chip and sheet,
  profiles; no level-up moments). With the switch off, or no summary (member
  Production), the levels stay. Level records are untouched.
* The journey delegates its actor through the founder and adds the round 3
  cases (39 checks).
