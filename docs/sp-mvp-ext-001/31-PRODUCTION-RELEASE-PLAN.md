# SP-MVP-EXT-001: Production release execution pack (31)

Dec 3, 2026. Founder direction: fastest safe path to Production, scope freeze,
**deployment separated from activation** (verified inactive capabilities may
deploy with their switches off; real rewards, paid AI, policy publication and
external registration stay separately controlled), one consolidated Production
authorization after staging acceptance, approval clicks grouped into one
session.

Prepared only. Nothing here touched `main`, `staging`, a hosted database,
Vercel, GitHub settings, a workflow run or a pull request. The **release
candidate (RC)** is the `staging` tip
fc0363a4f7fcce829967a7fcb766b5b31cd968e4 (PR #202, the loyalty handover and
audit corrections, on top of PR #200 at 8de0e57, the round 3 follow-ups, and
the round 3 integrated head 08517e3 promoted in PR #198). It carries **15 EXT
migrations, 20270104000000 to 20270116000000**; 20270115000000 is the
server-side audience count suppression and 20270116000000 is the legacy
handover (section 2.5). Its staging evidence is in section 0. The staging
acceptance session is in 32-STAGING-ACCEPTANCE-SESSION.md.

Words used: **PR-A** the Production promotion PR, **PR-B** the release
recording PR, **PR-C** the apply recording PR, **OOR** the out of order release
of 20261225000000 (26), **EXT** the SP-MVP-EXT-001 migrations.

## 0. The RC on staging (Dec 3 and Dec 4, 2026)

| Evidence | Result |
|---|---|
| `staging` tip | fc0363a4f7fcce829967a7fcb766b5b31cd968e4 (PR #202, squash merged Dec 4), after 8de0e573026ebe23c33bd9c0d4702f5841f27402 (PR #200) |
| Deploy database to staging, run #80 (id 47327776121), at fc0363a | applied the one new held migration, 20270116000000 (the legacy handover); 76 migrations, local and remote match; all 81 check files (001 to 082, there is no 015) passed, 130 PASS notices including check 082 |
| Deploy database to staging, run 47228349878, at 8de0e57 | applied the 14 held EXT migrations: 20270104000000, 20270104100000, 20270104200000, 20270105000000, 20270106000000, 20270106500000, 20270108000000, 20270109000000, 20270110000000, 20270111000000, 20270112000000, 20270113000000, 20270114000000, 20270115000000. All 80 check files (001 to 081) passed, 129 PASS notices, zero failures; the migration list shows 75 on both sides; all twelve SP-MVP-EXT-001 switches off |
| post-media v11 at 8de0e57, Verify Edge Functions run 47231174013 | passed (454 checks); reports `focus_areas:changed`, `creator_signals:changed` and `discover_settings:changed` |
| classify-posts v1 at 8de0e57 | deployed with an exact source match. Verify Edge Functions run 47231595021 failed (33 passed, 23 failed) only because the `CLASSIFY_WORKER_KEY` function secret is not set yet (the function answers 503 while unconfigured). Open: set the secret, no redeploy, then verify again |
| Edge Functions at fc0363a | PR #202 changed nothing under `supabase/functions` (`git diff 8de0e57 fc0363a -- supabase/functions` is empty), so the post-media and classify-posts sources deployed at 8de0e57 are the sources of the RC |

## 1. Critical path classification

A **release blocker** stops deploying the code and schema to member Production
safely with every switch off. A **feature activation blocker** stops turning a
capability on, not deploying it. **Non-blocking** items are deferred.

### 1.1 Release blockers (9)

| # | Item | Source | Owner | Closed by |
|---|---|---|---|---|
| R1 | Gate 1 settings (ruleset `staging release`, `staging` environment limited to `staging`, no repository secrets). The CI-only PR is already merged (#197, cf0d991) | 20 s.5, 28 s.7.1 | Founder | 20 s.2 clicks (15 min) |
| R2 | The RC on staging: promoted to `staging` (PR #198, PR #200, PR #202, tip fc0363a), database applied (run 47228349878, then run #80, id 47327776121, for 20270116000000), post-media deployed and verified (run 47231174013), classify-posts deployed. **Open:** classify-posts verified once `CLASSIFY_WORKER_KEY` is set (run 47231595021 failed only for that) | 29 s.2, 28 s.7.1, follow-ups, section 0 | Founder | set the secret, then Verify Edge Functions again |
| R3 | Staging acceptance of the RC with switches exercised (32) | 21 s.5, directive | Founder | 32 (100 min) |
| R4 | 20270115000000 (audience count suppression) and 20270116000000 (legacy handover) in the release: both are on the RC (fc0363a), in `members-held-migrations.txt`, `approved-migrations.sha256` and `members-checks.txt` (081 and 082), and applied on staging (run 47228349878, check 081 passed; run #80, id 47327776121, check 082 passed). **Open:** accepted with the RC in 32, including the mandatory loyalty acceptance criteria of 21 section 4. The release is 15 EXT migrations | follow-ups, PR #202, section 0 | Founder | 32 |
| R5 | One consolidated Production authorization (section 3.0) and a confirmed backup point (section 4.1) | directive, 26 s.8 | Founder | section 3.0 |
| R6 | PR-A merged into `main` with the six checks green, including Production compatibility on today's schema | 20 s.6, RELEASE-GOVERNANCE | Founder merges | section 3, step 2 |
| R7 | post-media redeployed to member Production at the PR-A commit and verified, **before** any EXT migration. Strictly the old build only fails to report the new register kinds, which no one can write while the switches are off; it stays a blocker because the held list makes it a precondition and a missed report breaks account deletion reporting once 200 such rows exist (17 s.4 step 1) | held list, 17 | Founder | section 3, step 3 |
| R8 | OOR of 20261225000000 (schema only; the official account not set up). 20270108000000, 20270110000000, 20270112000000 and 20270113000000 need it (`heldDependencies()`) | 26, 28 s.7.7 | Founder | section 3, step 4 |
| R9 | PR-B (release recording) merged after the OOR and before the EXT apply (section 2.3) | 26 s.9, this plan | Claude prepares, founder merges | section 3, step 5 |

### 1.2 Feature activation blockers (16)

| # | Item | Blocks | Source |
|---|---|---|---|
| A1 | The 149 pending mappings, 11 batches (none delegable); pilot batches first | focus_areas, goal_discover, content_classification | 25, 29 s.4.2 |
| A2 | Cultural community tier (elevated or high) | observed_summary_consent, focus_areas | 29 s.4.3 |
| A3 | Mapping review delegate | taxonomy_delegated_review | 29 s.4.4 |
| A4 | P18 and consent wording after counsel; three gaps (the phrase "deletes the summary", no wording version for the Discover activity setting, no creator background consent wording) | observed_summary_consent, focus_areas (high sensitivity), goal_discover, creator_profiles background | 24, 29 s.4.5 |
| A5 | Privacy notice and policy versions covering personalisation, reading signals, loyalty and Discover published and required | every member-facing switch | 09, 29 s.5 |
| A6 | Loyalty values, budgets, 14 day cooldown, emergency thresholds, integrity signal combinations; the nine mandatory loyalty acceptance criteria (21 section 4) passed on staging; a separate founder authorization of the legacy handover, because turning clique_loyalty on retires legacy content issuance (section 2.5) | clique_loyalty | 22, 28 s.7.4, 21 |
| A7 | Economics E1 to E7; real rewards stay paused (`sim.reward_settings`) | clique_loyalty with value, any real reward | 23 |
| A8 | Paid classification (D03): provider terms in writing, model, prices, retention, acceptance criteria, the evaluation run | classification_real_provider | 27, 28 s.7.5 |
| A9 | classify-posts on member Production: a reviewed code change to `deploy.mjs`, `verify.mjs` and the ledger rules (today they refuse it), worker key, `schedule-classification.sql` | content_classification, label_proposals, classification_outcomes | 20 s.1 |
| A10 | Discover ranking parameters (dr-0.1 is unapproved) | goal_discover | 16, 28 s.7.6 |
| A11 | Reading rule v1 approval (`sim.reading_rules.approved` false) | reading_sessions | 21 |
| A12 | A taxonomy version loaded and activated on member Production (`scripts/taxonomy/load.mjs`, `app_founder_taxonomy_activate`) | focus_areas, creator_profiles subjects, goal_discover | 21 B4, B5 |
| A13 | A member Production form of the post-media gate: `post-media-ready.mjs live` reads staging only; for Production, `verify-functions.yml` (member-production, post-media, deployed) plus `post-media-ready.mjs check --source-root <export of the main commit>` | focus_areas, member_preferences, goal_discover | 21 s.0 |
| A14 | Member screens: onboarding, preferences, creator profile, label proposals and For you have API code and no screen (21 s.2.1); under the scope freeze members see nothing new even with a switch on, except Boost status and reading in My Split and posts | member value of most switches | 21 s.2.1 |
| A15 | External registration (`ops.set_external_access`) and the official account setup (`ops.setup_official_account`), each its own founder step | members beyond the founder's; official posts | 26 s.9, EARLY-ACCESS-ACTIVATION |
| A16 | The audience privacy minimum (aud-priv-0.1, 5, provisional) approved | final value only; suppression is already stricter than none | follow-ups |

### 1.3 Non-blocking, deferred (8)

| # | Item | Why it does not block |
|---|---|---|
| N1 | 20261223000000, 20261224000000 (waitlist handoff and invitations), 20261226000000 (ads to several categories), 20261227000000 (official refinements) stay held | No EXT migration needs them (`heldDependencies()`); the hold guard passes with them held (section 2.2); 20261227000000 needs 20261225000000 and would need its own OOR entry, review and authorization |
| N2 | The docs branch taxonomy test still asserts Ask is proposed | Docs branch only |
| N3 | 21 does not exercise delegated review or the consent wording | Both stay off |
| N4 | Rolling back stream T alone is refused by design (chain 16, 15, 14, 13, 12) | Rollback limit, documented |
| N5 | The evaluation set relabel (questions to `pur.ask`) | Done on the follow-ups (30dd856); needed only for A8 |
| N6 | The staging photo cleanup test failing on untouched `main` | Fixed on the follow-ups (437cf46); local test, not a Production path |
| N7 | Requiring signed commits on `main` | Option only (section 3.1) |
| N8 | Two-factor authentication on GitHub and Supabase as the control against account takeover | Already the stated control (20 s.7); confirm before the session, not a change |

## 2. Migration manifest for member Production (`brfdqkondnnzsguailcc`)

### 2.1 Today

* `config/member-production-schema.json` `appliedThrough` **20261231920000**:
  56 migrations, the member subset through that version (foundation 10,
  activation 8 in one transaction, 38 later, of which 15 are the reviewed
  independent ones 20261228000000 to 20261231920000).
* Held (20): 20261223000000 to 20261227000000 and the 15 EXT migrations
  20270104000000 to 20270116000000.
* Edge Functions: avatar and post-media at a49e48c7 (ledger, Dec 1);
  classify-posts, join-waitlist and waitlist-bridge absent.

### 2.2 Older held migrations: what is released

Checked on a copy of the RC lists (fc0363a) with `heldGuardProblems()` and
`members-subset.sh verify`: releasing **20261225000000 plus the 15 EXT** while
**20261223000000, 20261224000000, 20261226000000 and 20261227000000 stay
held** gives **no hold rule problem**, and `members-subset.sh` accepts it (58
later, held exactly those four; 72 unheld).

| Version | Released? | How |
|---|---|---|
| 20261223000000 waitlist handoff | No | stays held (N1) |
| 20261224000000 waitlist invitations | No | stays held; its three RPCs stay in `rpc-ahead-of-production.json` |
| **20261225000000 official account** | **Yes, first** | OOR workflow `deploy-db-members-production-out-of-order.yml` (26 s.7 to s.9): one file, one transaction, recorded, catalog compared; schema only |
| 20261226000000 ads to several categories | No | stays held; `adsApproved` false |
| 20261227000000 official refinements | No | stays held: not needed by any EXT migration; releasing it needs a new `RELEASES` entry in `members-out-of-order-release.mjs` (a code change outside the scope freeze) |

### 2.3 The EXT migrations, in dependency order

Applied by one `deploy-db-members-production.yml` apply (one `db push`, no
`--include-all`: every one is newer than the newest recorded,
20261231920000). Version order is the dependency order the whole chain is
tested in; the two forward references (20270104000000 reads the switch names
of 20270104100000 and 20270104200000; 20270110000000 names `goal_discover`
of 20270111000000) are fail safe (`ops.feature_on` answers false for a missing
switch) and resolved within the same push. The CLI applies the files in
turn and stops at the first failure.

| # | Version | Needs (held) | Switch, created off | Why safe with switches off | Rollback script (staging; section 4) | Limits |
|---|---|---|---|---|---|---|
| 0 | 20261225000000 official account (OOR) | none | none | adds tables and functions, replaces seven definitions with identical signatures; no official account exists, so every reader gives the same rows; names reserved (`username_reserved`) | OOR `rollback` mode, phrase `REMOVE 20261225000000 FROM MEMBER PRODUCTION` (tested byte for byte) | refused once the account is set up or any migration that needs it is recorded, so it becomes irreversible at the EXT apply |
| 1 | 20270104000000 taxonomy foundation | 04100000, 04200000 | none | no taxonomy version loaded (0 rows); member read answers empty | `staging-rollback-taxonomy-foundation.sql` | refuses once a version is loaded |
| 2 | 20270104100000 member focus store | 04000000 | focus_areas | every member function refuses while off; no table grants | `staging-rollback-member-focus-store.sql` | refuses once a focus row or switch event exists |
| 3 | 20270104200000 creator profile store | 04000000 | creator_profiles | refuses while off | `staging-rollback-creator-profile-store.sql` | the same |
| 4 | 20270105000000 classification queue | none | content_classification | nothing enqueued while off; no worker deployed or scheduled on Production | `staging-rollback-classification-queue.sql` | refuses once a job exists |
| 5 | 20270106000000 reading sessions | 04100000, 04200000, 05000000 | reading_sessions | refuses while off; one unapproved rule seeded | `staging-rollback-reading-sessions.sql` | refuses once a session exists |
| 6 | 20270106500000 integration | 04000000, 04200000, 05000000 | none (existing) | classifier snapshot and founder backfill are functions, not run at apply | `staging-rollback-intelligence-integration.sql` | refuses once a backfill is recorded |
| 7 | 20270108000000 member preferences | **20261225000000**, 04000000, 04100000, 04200000, 05000000, 06500000 | member_preferences, observed_summary_consent | refuses while off; replaces `app_set_profile_details` after the OOR, same signature | `staging-rollback-member-preferences.sql` | the same |
| 8 | 20270109000000 classification corrections | 04000000, 05000000, 06500000 | label_proposals, classification_outcomes, classification_real_provider | refuses while off; real provider gated by flag, key, switch, caps, shadow mode | `staging-rollback-classification-corrections.sql` | the same |
| 9 | 20270110000000 Clique loyalty engine | **20261225000000**, 04100000, 04200000, 05000000, 06000000, 08000000, 09000000, 11000000 | clique_loyalty | no award while off; illustrative loyalty-v0; points simulated, not redeemable | `staging-rollback-clique-loyalty.sql` | refuses once an award or config event exists |
| 10 | 20270111000000 Discover ranking | 04000000, 04100000, 04200000, 05000000, 08000000 | goal_discover | For you is unchanged while off; dr-0.1 seeded unapproved | `staging-rollback-discover-ranking.sql` | refuses once settings are stored |
| 11 | 20270112000000 taxonomy review and privacy | the ten above | taxonomy_delegated_review | names all twelve switches in `app_features` (keeps every key today's frontend reads); consent gate on Discover | `staging-rollback-taxonomy-review.sql` (restores `app_features` and `discover.member_targets` byte for byte) | chain only: 16, 15, 14, 13, then 12 |
| 12 | 20270113000000 loyalty structure and integrity | **20261225000000**, 06000000, 10000000 | none | nothing earns while clique_loyalty is off; loyalty-eb2 only behind an operator step | `staging-rollback-loyalty-structure.sql` | the same as 9 |
| 13 | 20270114000000 classification fails closed | 05000000, 09000000 | none | the gate refuses an external provider without prices | `staging-rollback-classification-fail-closed.sql` | after 15 in the chain |
| 14 | 20270115000000 audience count suppression | none (`heldDependencies()` at 8de0e57) | none | **live, not switched**: replaces `app_my_audience` (20261201000000) with the same signature and folds follow source counts below 5 into "other"; only reduces what a creator sees; the frontend already suppresses the same way | `staging-rollback-audience-source-privacy.sql` (restores 20261201000000's body; `rollback-audience-source-privacy-test.sh`) | after 16 in the chain; it needs nothing held, but goes with this unit because the hold test requires every 2027 migration to be held until released |
| 15 | 20270116000000 loyalty legacy handover | **20261225000000**, 04000000, 04100000, 04200000, 05000000, 06000000, 08000000, 09000000, 10000000, 11000000, 12000000 (`heldDependencies()` at fc0363a) | none (gates on clique_loyalty) | **only gates** (section 2.5): with clique_loyalty off and no handover recorded, every legacy award, limit and message works exactly as today. Live but equivalent: the integrity scan's three engagement signals read the engagement itself (same windows and thresholds, equality before the handover proven by tests-local 625). `app_set_focus_intents` now refuses (today's frontend never calls it) | `staging-rollback-loyalty-legacy-handover.sql` (`rollback-loyalty-legacy-handover-test.sh`) | first in the chain; refuses once the handover has happened (clique_loyalty enabled at any time since) |

### 2.4 What the recording PRs change, and when

Production compatibility rule: the frontend must work on the deployed schema
at every moment. PR-A ships the frontend while all 15 stay held; every
new call is in `config/rpc-ahead-of-production.json` with its fallback (43
entries at fc0363a: 3 waitlist, 8 official, 32 EXT; Production compatibility
sweep 136 of 136 on integration 3 and again on PR #202).

| When | PR | Changes | Proof prepared (copy of the RC lists) |
|---|---|---|---|
| Before the session | **PR-A** promotion | the accepted RC tree; held list unchanged (20 held) | CI six checks |
| **After** the OOR apply, **before** the EXT plan | **PR-B** release recording | `members-held-migrations.txt`: remove 20261225000000 and the 15 EXT lines (4 held remain). `members-independent-migrations.txt`: add 20261225000000 (26 s.9 wording) and each EXT version with "released to member Production with the integrated SP-MVP-EXT-001 unit, founder authorization of <date>, switches off". `rpc-ahead-of-production.json`: remove the 8 official entries (the guard names exactly these: checked). `scripts/members-workflows.test.mjs`: the pinned held list, the "every 2027 migration is held" assertion (now: held, or released by a recorded authorization), the release unit pins; `scripts/check-rpc-compat.test.mjs`: 20261225000000 out of the "never applied" pin; `scripts/members-out-of-order-release.test.mjs` pins. `appliedThrough` stays 20261231920000 | guard: no problems; RPC guard: exactly the 8 official entries stale, none else |
| **After** the EXT apply | **PR-C** apply recording | `appliedThrough` to 20270116000000; remove the 32 EXT entries the guard names (3 waitlist entries remain); `config/function-deployments.json`: the post-media deployment with its verify run id; the evidence in this document | RPC guard with `appliedThrough` 20270116000000 names exactly 40 stale entries of the 43 (8 official, 32 EXT; 20270115000000 and 20270116000000 add none, they replace functions Production already has, such as `app_my_audience` and `app_features`; the 32nd EXT entry, new since 8de0e57, is `app_observed_creator_profile` of 20270106500000, now called by the PR #202 settings screen); after PR-B removed 8, PR-C removes 32 |

`supabase/members-checks.txt` needs **no change** in PR-B or PR-C: it already
maps 041 to 20261225000000 and 059 to 082 to the 15 EXT migrations (081 is
20270115000000's check, 082 is 20270116000000's). `members-run-checks.sh` reports a check as held while its
migration is held, skipped while it is released but not recorded, and
requires it in apply mode once recorded.

Why this order: PR-B merged before the OOR would put 20261225000000 in the
applied set while Production lacks it (the RPC guard and the sweep would
pass against a schema Production does not have). PR-B not merged before the
EXT apply: the apply workflow leaves held migrations out of its folder, and
after the OOR the normal workflow fails closed ("the hold was bypassed")
until PR-B lands, which is the intended window. PR-C after the apply: raising
`appliedThrough` first would claim functions Production lacks.

### 2.5 The legacy handover (20270116000000) at Production

The migration only gates. The handover from the legacy gam2-v1 content and
engagement awards to the Clique loyalty engine is recorded the first time
`clique_loyalty` is enabled, by any path (an AFTER trigger on
`ops.feature_switches`), and it is one way.

* **At this release `clique_loyalty` stays off**, so the handover is **not
  recorded** and legacy behaves as today: likes, saves, comments, video
  completions, reposts, shares and original posts earn as before, with their
  daily limits and messages. `app_features` names `legacy_content_retired`,
  false. 20270110000000 creates the switch off in the same push, so the
  migration's own "already on" path does not apply.
* Step 7 confirms it: `select retired_at from sim.legacy_handover;` is null
  and `select count(*) from sim.economy_events where setting =
  'legacy_content_retired';` is 0.
* **Activating `clique_loyalty` in Production later retires legacy content
  issuance through the trigger.** Turning the switch off again, the global
  pause or a loyalty emergency never bring legacy back; referral points keep
  working in every state; only `ops.restore_legacy_content_awards` with the
  phrase `RESTORE LEGACY CONTENT AWARDS` undoes it, owner only, refused while
  the switch is on. That activation therefore needs its **own founder
  authorization**, separate from the authorization in 3.0 and given only
  after the mandatory loyalty acceptance criteria (21 section 4) pass on
  staging (A6).

## 3. Deployment sequence: one Production execution session

### 3.0 The consolidated authorization (given once, after 32)

> I accept the staging release of `<RC commit>` and authorize its deployment
> to member Production with every SP-MVP-EXT-001 switch off: the merge of
> PR-A into `main` (frontend to app.splitpost.ca); post-media to member
> Production at that commit; the out of order release of 20261225000000
> (schema only, the official account not set up, 26 s.8); PR-B; the
> member Production apply of the 15 migrations 20270104000000 to
> 20270116000000; PR-C. 20261223000000, 20261224000000, 20261226000000
> and 20261227000000 stay held. `clique_loyalty` stays off, so the legacy
> handover is not recorded and legacy points work as today; activating it
> later needs its own authorization. No switch is turned on, no reward is made
> real, no paid AI is called, no policy is published and external
> registration is not changed by this authorization. A current backup point
> is confirmed.

### 3.1 Signed commits

The staging ruleset requires signed commits, so **every commit in a promotion
PR (into `staging` or `main`) must have a verified signature**. Claude builds
promotion and recording commits with plain `git commit`, which this
environment signs, and never with `git commit-tree` or `--no-gpg-sign`;
Claude's own commits follow the same rule. Before asking for a merge Claude
checks every commit of the PR shows "Verified" (`gh api
repos/muyiwaomosa/crevant-prototype/pulls/<n>/commits`, `verification.verified`).
**Option, not a change:** add "Require signed commits" to `main`'s protection
as well; squash merges by GitHub are signed, so it costs nothing in normal
use.

### 3.2 Steps

Each run below is started from **Actions** on branch `main`, with
`expected_commit` the full SHA of `main` at that moment and
`confirm_project_ref` `brfdqkondnnzsguailcc`, and needs one
**`members-production` environment approval**. `main` must not move between
steps 3 and 4 (the runs check the commit).

| Step | Who | Action | Verify | Stop if |
|---|---|---|---|---|
| 0 Preflight (10 min) | F, C | Founder: section 4.1 backup check; 2FA on GitHub and Supabase; no repository secrets. Claude: PR-A green, every commit verified, the RC tree equals the accepted staging tip (`git diff <staging tip> <PR-A head>` empty), `node scripts/e2e/production-smoke.mjs --phase pre-database --expect-commit <current main>` passes on the live site | all pass | any fails |
| 1 Baseline, optional (5 min) | F | **Deploy database to member Production**, mode `check` at current `main` | "Not yet applied: none", held 20, "Member Production checks passed" | any error |
| 2 Frontend (15 min) | F | **Merge PR-A** (from `claude/ext-production-promote`: parent the current `main`, tree exactly the accepted staging tip; squash). Vercel builds `main` for app.splitpost.ca | Vercel deployment Ready; `production-smoke.mjs --phase pre-database --expect-commit <M1>` (Claude, and with the founder's token: section 6); manual list 6.2 items 1 to 4 | page error, any failed request, smoke failure: Vercel instant rollback (4.3), stop |
| 3 post-media (15 min) | F | Mode `check` at M1 (the run id is the deploy's `--db-check-run`); on your computer at M1: `node scripts/functions/deploy.mjs deploy --target member-production --function post-media --commit <M1> --operator founder --db-check-run <id> --confirm "DEPLOY post-media TO brfdqkondnnzsguailcc"`; then **Verify Edge Functions** (`member-production`, `post-media`, `deployed`, M1, the printed version) | verify passes; `node scripts/functions/post-media-ready.mjs check --source-root <export of M1>` names all three kinds (Claude) | deploy or verify fails: `deploy.mjs rollback` to a49e48c7 (ledger), stop |
| 4 Official account schema (25 min) | F | **Release a held migration to member Production out of order**, mode `verify`, version 20261225000000, at M1; then mode `apply`, phrase `RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER`, `backup_confirmed` true | "Verified ... can be applied out of order now"; then "Applied: 20261225000000 in one transaction and recorded; 24 objects created, 7 definitions replaced, nothing else changed"; 26 s.9 step 6 queries (0 rows set up, 7 triggers, no other held version recorded) | any `refused`: nothing changed, stop. After apply, a failed query: OOR `rollback-verify`, then `rollback` |
| 5 PR-B (15 min, CI runs during step 4) | F | **Merge PR-B** (opened by Claude right after step 2, rebased on M1) | CI green; `main` = M2 | CI red: do not merge; Production is consistent (official schema applied, EXT held); fix PR-B |
| 6 EXT plan (20 min) | F | Mode `plan` at M2 | "Not yet applied": exactly the 15 EXT versions, 20270104000000 to 20270116000000; dry run "Would push" them in order; nothing older | anything else listed: stop |
| 7 EXT apply (25 min) | F | Mode `apply` at M2, phrase `APPLY TO MEMBER PRODUCTION`, `backup_confirmed` true | "Every migration is applied."; `members-run-checks.sh --require-all` passes (041, 059 to 082 run); section 6 snapshot: twelve switches false, the legacy handover not recorded (section 2.5), no grants to `anon` or `authenticated` in `taxonomy`, `focus`, `intel`, `signals`, `discover` | a failed migration: the CLI stops; switches are off, so members are unaffected; Claude reads the log; fix forward (4.2) |
| 8 PR-C and final check (20 min) | F | **Merge PR-C**; mode `check` at M3 | "Not yet applied: none"; held 4; 72 migrations recorded (56 today, 57 after step 4, plus the 15); checks passed; `production-smoke.mjs --phase post-database --expect-commit <M3>` with the token | any failure: Claude investigates; the switches stay off |

Clicks in the session: 3 merges; 7 `members-production` approvals (step 1
check, step 3 check, step 4 verify and apply, step 6 plan, step 7 apply, step
8 check), or 6 if you skip the optional step 1 baseline (step 3's check reads
the same state); 1 deploy command; 1 verify run (no approval).

### 3.3 The Production promotion PR (PR-A)

* **From** `claude/ext-production-promote` **into** `main`. Built by Claude
  after acceptance with plain `git commit` (signed): parent the current
  `main` tip, tree exactly the accepted `staging` tip.
* **Contains** (against `main` cf0d991 at the time of writing): the 15 EXT
  migrations and their approved hashes, held list, checks 059 to 082, local tests and rollback scripts; the OOR script,
  rehearsal and workflow (`deploy-db-members-production-out-of-order.yml`);
  the held guard; post-media's register kinds; classify-posts (staging only);
  the taxonomy, AI evaluation and loyalty tooling; documents 14 to 32.
* **Frontend, file level** (`src/`, `main` cf0d991 to the staging tip
  fc0363a; build config, `index.html`, `public/`, `vercel.json`,
  `package.json` unchanged): 44 non-test files, +6 080 / -213 (test files
  and `src/test/` left out; `src/site`, `src/public` unchanged; at 8de0e57
  it was 28 files, +3 148 / -151, and PR #202 added the rest). Besides the files named below, this includes
  `control.tsx` (Control Center switch labels wrap at 320 px, 4 lines) and
  `api/foundationsCommon.ts` (shared helpers for the inert API modules).
  * **Live for members:** the publishing refinement (`media.tsx`,
    `publishing.ts`, `publishingStore.tsx`, `pages.tsx`, `MemberArea.tsx`,
    `index.css`: publishing continues across the app, a compact publishing
    line, "Your post is live!" only once the post exists, rows 77 to 81);
    follow source counts below 5 folded into "other"
    (`privacyThresholds.ts`, `api.ts`, `relationships.tsx`).
  * **Inert (switch off or function absent, each with its fallback):** the
    API modules under `src/app/api/` (focus, creator profile, preferences,
    reading, label proposals, loyalty, Discover ranking, taxonomy,
    personalisation copy), `ReadingTracker.tsx` and `readingSession.ts`
    (only with `reading_sessions` on), `boostStatus.tsx`, `connection.tsx`,
    `split.tsx`, `splitNarrative.tsx`, `boost.tsx` (Boost status replaces the
    levels only with `clique_loyalty` on). From PR #202: the loyalty member
    experience (`loyaltyCopy.ts`, `loyaltyReading.tsx`, `pointsStore.ts`,
    `recognition.tsx`, `video.tsx`, `videoSession.ts`, `tour.tsx`,
    `components.tsx`, and more of `connection.tsx`, `split.tsx`,
    `splitNarrative.tsx`, `boost.tsx`, `pages.tsx`), where legacy schedules,
    daily limits and the 2,500 bar are hidden only once `app_features`
    reports `legacy_content_retired`, which stays false at this release
    (section 2.5); and the 08 onboarding and preferences screens
    (`memberSetup.tsx`, `makeYours.tsx`, `preferencesModel.ts`,
    `api/memberPreferences.ts`, `onboarding.tsx`, `profileDetails.tsx`,
    `discoverSettings.tsx`, `MemberRoutes.tsx`), shown only with their
    switches on; the `settings/sharing` route exists but nothing links to it
    while they are off.
  * **Byte level:** Claude builds `main` and PR-A as member Production builds
    (`VERCEL_ENV=production`, `scripts/check-member-app-bundle.mjs`) and
    attaches both manifests and the changed asset list to the PR; the public
    site build (`src/site`) must be byte identical (no file under it changes).

### 3.4 Edge Functions decision

* **post-media:** deployed at M1 before any EXT migration (R7).
* **avatar:** unchanged since a49e48c7; not redeployed.
* **classify-posts: not deployed to member Production, not even inert.**
  `deploy.mjs`, `verify.mjs`, `ledger.mjs` and `deploy-record.mjs` refuse it
  for member Production while classification is unauthorized; deploying it
  inert would need a reviewed code change to those guards, which widens the
  release and removes a fail-closed control for no benefit:
  `content_classification` is off, no job can be enqueued, and nothing
  schedules the worker. The smoke test asserts it answers 404. Its deploy
  is part of activation (A9).
* **waitlist-bridge, join-waitlist:** stay absent.

## 4. Backup and rollback

### 4.1 Before any database step (founder, Supabase dashboard)

Project `splitpost-members-production`, **Database, Backups**:

* **Scheduled backups:** the most recent daily backup is from the last 24
  hours and shows Completed. Write down its time.
* **Point in time recovery:** if enabled, write down the current time as the
  restore point (it is the "restore point" of `backup_confirmed`). If not
  enabled, the daily backup is the restore point; enabling PITR for the
  release window is an option with a cost (your decision).
* **Database, Migrations** (or the step 1 check log): newest recorded
  20261231920000, 56 rows.

A restore replaces the whole database: member data written after the
restore point is lost. It is the last resort, never the first response.

### 4.2 Per step

| Step | Reversible by | Until |
|---|---|---|
| 2 Frontend | Vercel instant rollback (4.3); or a revert PR | always (the earlier frontend works on every later schema: forward compatible migrations, rule 2) |
| 3 post-media | `deploy.mjs rollback --target member-production --function post-media --commit a49e48c7... --confirm "ROLL BACK post-media ON brfdqkondnnzsguailcc TO a49e48c7229f" ...` | before 20270104100000 is recorded (afterwards the old build would leave new kinds unreported) |
| 4 OOR | OOR `rollback-verify`, then `rollback` with `REMOVE 20261225000000 FROM MEMBER PRODUCTION`; revert PR-B with it | until the EXT apply (step 7) or any official account setup |
| 5 PR-B | revert PR | before step 7 |
| 7 EXT | switches stay off (the first response is always a switch, `app_founder_set_switch`); fix forward by a new reviewed migration. The staging rollback scripts are tested on a fresh apply and refuse once anything was used, but **no member Production rollback is authorized or wired** (17 s.4); running one is a separate founder decision with its own phrase | n/a |
| 8 PR-C | revert PR | any time; it only records |

### 4.3 Vercel instant rollback (frontend)

Vercel, project `splitpost-app`, **Deployments**, the previous Production
deployment (the one before PR-A, commit cf0d991 or later), **...**, **Instant
Rollback**, confirm. app.splitpost.ca serves it within seconds. Vercel then
stops promoting new `main` builds automatically until you promote one again
("Undo Rollback" or **Promote** on a later deployment). Verify with
`production-smoke.mjs --phase <current> --expect-commit <rolled back commit>`.

### 4.4 Irreversible points

1. **Step 7 recorded:** the OOR can no longer be rolled back, and the EXT
   schema stays (fix forward). This is the point of no return.
2. Any switch turned on in Production: the staging style rollback scripts
   refuse from then on.
3. The official account set up (not in this release).
4. Merging PR-A publishes the live publishing refinement to members (reversible
   by Vercel rollback, but members will have seen it).

## 5. Feature activation sequence (after deployment, separately authorized)

Switches are **global** (`ops.feature_switches`), not per account. "Founder
verification" means turning a switch on briefly while member Production holds
only the founder's controlled accounts (external access closed; check
`select count(*) from ops.member_access` first), verifying, and turning it off
again, all recorded in `ops.feature_switch_events`. Once members exist, there
is no founder-only mode.

| Order | Switch | Prerequisites | Who authorizes | Founder verification only? |
|---|---|---|---|---|
| 1 | reading_sessions | A5 (reading signals in the notice), A11 | Founder | **Yes** (nothing is awarded while clique_loyalty is off) |
| 2 | creator_profiles | A4 (background consent wording), A5, A12 | Founder, counsel for wording | **Yes** (self-declared, no screen) |
| 3 | focus_areas | A1 pilot batches, A2, A4, A5, A12, A13 | Founder, counsel | Yes, after A12 and A13, standard sensitivity areas only |
| 4 | member_preferences | 3, A13 | Founder | Yes, after A13 |
| 5 | goal_discover | 3, 4, A10, A4 (Discover activity wording), A13 | Founder | Yes, after A13 |
| 6 | observed_summary_consent | 2, A2, A4 (P18) | Founder, counsel | No |
| 7 | clique_loyalty | 1, A6 (including the nine loyalty acceptance criteria), A7, A5 (Rewards Rules update); points stay simulated; real rewards stay paused | Founder, with the separate handover authorization (2.5) | **No**: turning it on even briefly records the handover and retires legacy content issuance for every member until an owner restore |
| 8 | content_classification | A1, A9, D03 (stand-in or provider) | Founder | No (needs classify-posts on Production) |
| 9 | label_proposals, classification_outcomes | 8 | Founder | No |
| 10 | classification_real_provider | 8, A8 (paid AI) | Founder, separately | **Never** for verification |
| 11 | taxonomy_delegated_review | A3 | Founder | No |
| Separate | Real rewards, policy publication, external registration, official account setup, ads | each its own decision (A5, A7, A15; `adsApproved`) | Founder | n/a |

## 6. Production smoke tests

### 6.1 Automated: `scripts/e2e/production-smoke.mjs`

```
node scripts/e2e/production-smoke.mjs --phase pre-database|post-official|post-database --expect-commit <sha> [--dry-run]
SMOKE_ACCESS_TOKEN=<founder test account token> node scripts/e2e/production-smoke.mjs ...
```

Read only, every request a GET: the app page (member build, noindex, the
expected `splitpost-commit`, CSP connecting only to member Production,
nosniff, DENY), every script it names (member Production URL, never staging
or the waitlist), Edge Functions without a key (avatar and post-media
deployed and refusing; classify-posts, join-waitlist, waitlist-bridge 404).
With `SMOKE_ACCESS_TOKEN` (the founder's own test account access token, from
the browser's session storage; never a member's; never printed), STABLE
functions by GET (PostgREST runs these read only, so they cannot write):
`app_features` (the twelve EXT switches not named before the database, named
and false after; ads off), `app_official_account` (from post-official), and
eight EXT reads (from post-database). It never signs in. Project references
come from `config/supabase-projects.json`. Tests without network:
`node --test scripts/production-smoke.test.mjs` (12 passed).

### 6.2 Manual (founder, phone and laptop, 10 min, after steps 2 and 8)

1. app.splitpost.ca signs in; Home, Discover, Clique, Create, My Split,
   Profile, Settings open with no error.
2. Publish a text post on the founder test account; leave Create while it
   publishes: the publishing line shows, "Your post is live!" appears once,
   View post opens it, it appears once. Delete it (or keep).
3. My Split: levels as before, no Boost status (clique_loyalty off),
   "simulated, not redeemable" unchanged.
4. Creator audience: follow sources show no count below 5.
5. After step 8: Settings, Your data: the copy downloads; no new screen
   appears anywhere.

## 7. Privacy, policy and operational prerequisites

| Item | Owner | Blocks |
|---|---|---|
| Backup point confirmed (4.1) | Founder | Release |
| 2FA on GitHub and Supabase | Founder | Release (confirm) |
| Signed commits on promotion PRs (3.1) | Claude | Release |
| Hold lists and RPC allowlist edits in PR-B and PR-C | Claude | Release |
| post-media at M1, recorded in the ledger (PR-C) | Founder deploys, Claude records | Release |
| Privacy notice and policy versions for personalisation, reading, loyalty, Discover; required versions set | Founder, counsel | Activation |
| Consent and P18 wording (24, three gaps) | Counsel, founder | Activation |
| Cultural community tier | Founder | Activation |
| Mapping review (149) | Founder | Activation |
| Retention and deletion: the register kinds reported by post-media | Claude verifies | Activation (A13) |
| Provider terms in writing (D03), prices, retention | Founder | Activation (paid AI) |
| Loyalty values, economics E1 to E7, Rewards Rules | Founder | Activation |
| The legacy handover authorization (2.5), after the nine loyalty acceptance criteria pass on staging | Founder | Activation of clique_loyalty |
| Audience privacy minimum aud-priv-0.1 | Founder | Neither (provisional value is protective) |
| External registration and official account setup | Founder | Separate steps |

## 8. One-page timeline

| Block | When (provisional) | Duration | Founder actions |
|---|---|---|---|
| **Staging release** | done Dec 3 and Dec 4 (section 0), except one step | 5 min left | Set the classify-posts `CLASSIFY_WORKER_KEY` secret and run Verify Edge Functions again (R2) |
| **Staging acceptance session** (32) | within 3 days of the staging release | 100 min | Run the prepared switch and snapshot blocks; visual, experience and business acceptance across member, creator and founder journeys; say "accepted" or name the failures |
| **Production authorization** | the same day | 10 min | Read sections 1 to 4; give the text of 3.0 (one message) |
| **Production execution session** | the next working day | about 2.5 hours, of which about 45 min of your attention | Steps 0 to 8: 3 merges, 7 environment approvals, 1 deploy command, 1 verify run, the backup check, the manual list |
| **Activation decisions** | Dec 15 to Jan 29 (29 s.5) | sessions of about 30 min | Mapping batches, wording after counsel, values (about Jan 22), policies (by Jan 27), then switches in section 5 order, one at a time; external registration for the pilot (about Feb 1) |

Deployment no longer waits for values, counsel or mappings: with switches off
it needs only staging acceptance, so Production can carry the code and schema
in mid December and the January decisions only turn things on.
