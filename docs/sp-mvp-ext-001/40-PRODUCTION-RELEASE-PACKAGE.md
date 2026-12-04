# SP-MVP-EXT-001: Production release package (40)

Dec 4, 2026. Founder direction: the fastest safe path to member Production,
**deployment separated from activation**. Where a capability is isolated behind
a switch that is created off, its open activation decisions do not delay
deployment. Real rewards, paid AI, policy publication and external
registration stay separately controlled.

This consolidates 31-PRODUCTION-RELEASE-PLAN.md and
32-STAGING-ACCEPTANCE-SESSION.md (branch `claude/ext-production-release-plan`)
against the current `staging` tip and re-checks each migration in its SQL.
Prepared only: nothing here touched `main`, `staging`, a hosted database,
Vercel, GitHub settings or a workflow run.

**Release candidate.** `staging` at 6ef1834aa3fed8af9c4a02122dd0e45b0d48c79f
(PR #203). Since the RC named in 31 (fc0363a, PR #202) only PR #203 landed: a
frontend fix (a just qualified read's loyalty award shows as new) and a browser
journey. No migration, no Edge Function, no config. PR #203's six CI checks
are green, Production compatibility included. If PR #204 (loyalty acceptance
scripts, governance text) or PR #201 (taxonomy loader) merge first, they join
the tree; neither has a migration or a frontend change.

## 1. What member Production lacks, in apply order

Member Production today (`config/member-production-schema.json`):
`appliedThrough` 20261231920000, 56 migrations. Staging has 76. The 20
missing are the held ones. This release applies **16**: 20261225000000 out of
order, then the 15 SP-MVP-EXT-001 migrations in one ordinary apply. Four stay
held (section 1.3).

"Switch, created off" was verified in the SQL: every `insert into
ops.feature_switches` in these files writes `enabled = false`, and each seeded
configuration row is `approved = false`. "Data on apply" lists every top level
insert, update and delete (function bodies excluded), found by reading each
file statement by statement.

### 1.1 Step 4 of section 5: the out of order release (its own workflow)

| # | Version | What it does | Behind a switch created off? | Data changes on apply | Rollback | Check |
|---|---|---|---|---|---|---|
| 0 | 20261225000000 official account | The official Splitpost account and official distribution: 24 new objects (tables, functions, seven guard triggers) and 7 replaced definitions with identical signatures (`app_feed_items_page`, `app_set_profile_details`, `app_founder_overview`, `app_founder_activation`, `ops.connections`, `social.visible_members`, `social.listed_members`) | **No switch.** Inert because no official account exists until the separate `ops.setup_official_account` step: every replaced reader returns the same rows, and the onboarding follow returns at once. **Live:** a new username or display name that reads as "splitpost" is refused (`username_reserved`, `display_name_reserved`); both frontends already show the message; existing names are never checked | none (no insert, update or delete at top level) | OOR workflow mode `rollback-verify`, then `rollback` with `REMOVE 20261225000000 FROM MEMBER PRODUCTION` (tested byte for byte). Refused once the official account is set up or once any migration that needs it is recorded, so **irreversible after step 7** | 041 |

### 1.2 Step 7 of section 5: one apply of the 15 (`deploy-db-members-production.yml`, mode `apply`)

All 15 are newer than the newest recorded (20261231920000), so the normal
`db push` takes them in version order without `--include-all`, one transaction
per file, stopping at the first failure. Version order is the dependency order
staging and CI test.

| # | Version | What it does | Behind a switch created off? | Data changes on apply | Rollback (staging script, `scripts/db/`) | Checks |
|---|---|---|---|---|---|---|
| 1 | 20270104000000 taxonomy foundation | New `taxonomy` schema, founder load and activate functions, a member read | Yes: no version is loaded (0 rows), the read answers empty; reads the focus_areas and creator_profiles switches of 2 and 3 (fail safe until they exist) | none | `staging-rollback-taxonomy-foundation.sql` (refused once a version is loaded) | 059 |
| 2 | 20270104100000 member focus store | Private `focus` schema, owner-only functions, consent records, deletion register kind `focus_areas` | Yes, `focus_areas` | the switch row (off); widens three check lists from their current definitions | `staging-rollback-member-focus-store.sql` | 060 |
| 3 | 20270104200000 creator profile store | Declared creator profile tables and functions | Yes, `creator_profiles` | the switch row (off); widens two check lists | `staging-rollback-creator-profile-store.sql` | 061 |
| 4 | 20270105000000 classification queue | `intel` schema, queue, worker claim, spend ledger; two triggers on `social.posts` | Yes, `content_classification`. The post triggers return at once while off and swallow any error ("classification must never stop a post being published"). Provider `stub`, prices 0, shadow mode on | the switch row (off); one `intel.settings` row with those defaults | `staging-rollback-classification-queue.sql` | 062, 063 |
| 5 | 20270106000000 reading sessions | Server issued reading sessions, qualification records, a hook on `sim.video_sessions` | Yes, `reading_sessions` (the video hook returns at once while off); rule `reading-v0` seeded `approved = false` | the switch row (off); one rule row, one settings row; widens the integrity flag kinds | `staging-rollback-reading-sessions.sql` | 064, 065 |
| 6 | 20270106500000 integration | Classifier taxonomy snapshot, observed creator profile, founder backfill (functions, not run) | Yes, under the existing switches of 1 to 5 | widens one founder record list | `staging-rollback-intelligence-integration.sql` | 066 |
| 7 | 20270108000000 member preferences | Needs Matrix v0.2 columns, member introduction, P18 opt-in; replaces `app_set_profile_details` and `app_set_creator_topics` (same signatures, limits 5 and 3 while off) | Yes, `member_preferences` and `observed_summary_consent` | the two switch rows (off); updates on `taxonomy.mappings`, `social.creator_profile_settings`, `social.creator_background`: all three tables come from this push and are empty on Production, so nothing changes | `staging-rollback-member-preferences.sql` | 067, 068 |
| 8 | 20270109000000 classification corrections | Creator correction proposals, hybrid outcomes, the real provider gate; a trigger on `social.posts` deletes | Yes, `label_proposals`, `classification_outcomes`, `classification_real_provider` | the three switch rows (off); facet check lists; a default `eligibility` column marked unapproved | `staging-rollback-classification-corrections.sql` | 069, 070 |
| 9 | 20270110000000 Clique loyalty engine | Versioned loyalty configuration, awards and ledger (simulated points, not redeemable), emergency controls; a trigger on `social.posts` hidden changes | Yes, `clique_loyalty`; `loyalty-v0` and `loyalty-eb2` both `approved = false` | the switch row (off); two config rows, one settings row, one emergency row (nothing paused) | `staging-rollback-clique-loyalty.sql` | 071, 072 |
| 10 | 20270111000000 Discover ranking | Intentional For you ranking framework | Yes, `goal_discover`; `dr-0.1` seeded `approved = false`; For you is unchanged while off | the switch row (off); one config row | `staging-rollback-discover-ranking.sql` | 073, 074 |
| 11 | 20270112000000 taxonomy review and privacy | Delegated mapping review, high sensitivity consent, Discover settings in the access copy; replaces `app_features` (keeps every key both frontends read, names the twelve switches) | Yes, `taxonomy_delegated_review` | the switch row (off); widens the deletion register kinds (`discover_settings`) | `staging-rollback-taxonomy-review.sql` (only in the chain 16, 15, 14, 13, 12) | 077, 078 |
| 12 | 20270113000000 loyalty structure and integrity | Consistency and integrity governance on the C2 engine; founder or delegate emergency controls with review dates | Yes, under `clique_loyalty` (off); `loyalty-eb2` only by an explicit operator phrase | two config columns with defaults; two role rows and one authority row; an update of the emergency row that matches nothing (nothing paused) | `staging-rollback-loyalty-structure.sql` | 075, 076 |
| 13 | 20270114000000 classification fails closed | The gate refuses an external provider without prices | No switch needed: only reachable with `classification_real_provider` on | none | `staging-rollback-classification-fail-closed.sql` | 079, 080 |
| 14 | 20270115000000 audience source privacy | `app_my_audience` folds follow source counts below 5 into "other" and returns the minimum it used | **No switch: live.** Only reduces what a creator sees; drop and create run in one transaction with the grant restored; one added column, which both frontends ignore or use | one `ops.privacy_thresholds` row (`follow_source_minimum` 5, provisional) | `staging-rollback-audience-source-privacy.sql` | 081 |
| 15 | 20270116000000 legacy handover | Gates legacy gam2-v1 content and engagement issuance on the handover; replaces `sim.award`, `sim.award_core`, `sim.capture_connection`, `sim.integrity_scan`, `app_latest_award`, `app_video_session_report`, `app_features`, `app_set_profile_details`, `app_set_creator_topics`; adds an AFTER trigger on `ops.feature_switches` | **Gated, partly live.** With `clique_loyalty` off and no handover recorded, every legacy award, limit and message works as today (tests-local 620 and 625, check 082). Live but equivalent: the founder's integrity scan reads three engagement signals from the engagement itself (same windows and thresholds). Live: `app_set_focus_intents` always refuses (no screen calls it); the interest and posting topic limits refuse a list over the limit only when it adds an item (no member can be over the limit today) | one `sim.legacy_handover` row (not retired); the economy events setting list; the "already on" handover statement matches nothing because `clique_loyalty` is created off by 9 in the same push | `staging-rollback-loyalty-legacy-handover.sql` (first in the chain; refused once the handover happened) | 082 |

No file in the release grants a table to `anon` or `authenticated`, and none
contains a statement that cannot run in a transaction. No migration file was
edited for this package.

**Member Production rollback.** The staging rollback scripts are tested on a
fresh apply and refuse once anything was used, but no member Production
rollback is wired or authorized (17 section 4). After step 7 the first
response is always a switch (`app_founder_set_switch`, all off already), then
fix forward by a new reviewed migration. Running a staging style rollback on
Production would be its own founder decision.

### 1.3 Staying held

| Version | Why it stays held | Blocks nothing in this release because |
|---|---|---|
| 20261223000000 waitlist handoff | waitlist to member journey not approved for Production | nothing released uses it (`heldDependencies()`) |
| 20261224000000 waitlist invitations | the same | its three RPCs stay in `config/rpc-ahead-of-production.json` with their fallbacks |
| 20261226000000 ads to several categories | `adsApproved` false | nothing released uses it |
| 20261227000000 official refinements | not needed by any EXT migration; needs its own out of order entry | needs only 20261225000000, which this release provides |

## 2. What I verified for this package

| Check | Result |
|---|---|
| The release unit on a copy of the lists (20261225000000 and the 15 released, four held): hold rules R1 to R4, `members-subset.sh verify` | no problem; held exactly the four; the normal apply would push exactly the 15; the 15 without 20261225000000 are refused. New test in `scripts/members-workflows.test.mjs` |
| The RPC guard through the two recording PRs, with this frontend | after the out of order release and PR-B: exactly the 8 official entries are stale; after PR-C (`appliedThrough` 20270116000000): exactly 40 (8 official, 32 EXT); with them removed nothing is left but the 3 waitlist entries. New test in `scripts/check-rpc-compat.test.mjs` |
| Production compatibility sweep, frontend at the RC, database at **today's** member Production schema (56 migrations) | **136 of 136 pass** (local run Dec 4, `scripts/e2e/production-schema-compat.sh`, own project id and ports); the official and EXT calls degrade as allowlisted. The same job was green in CI on PR #203 |
| Production compatibility sweep, frontend at the RC, database at the **post-release** state (72 migrations through 20270116000000, four held, 3 allowlist entries) | **136 of 136 pass** (local run Dec 4, on a scratch copy with the PR-B and PR-C list changes applied); no call is degraded except the 3 waitlist ones |
| Existing tests | `node --test` on `members-workflows`, `check-rpc-compat` and `members-out-of-order-release`: 150 of 150 pass; `scripts/db/test-guards.sh` 158 passed; `check-approved-migrations.sh` and `members-subset.sh verify` pass. Publishing journey (`scripts/e2e/publishing-journey.sh`, real local Supabase, all migrations, switches off): 57 checks pass, none failed |

Note on the post-release sweep: locally 20261225000000 runs in version order;
on Production it runs after 20261228000000 to 20261231920000. The end state is
the same because hold rule R1 forbids those later migrations to redefine
anything it defines, and the out of order script refuses if a newer applied
migration redefines what it replaces.

## 3. Blockers and improvements

### A. Blockers to deploying safely (must be true before the apply and the `main` merge)

| # | Item | Owner | Status |
|---|---|---|---|
| A1 | The founder accepts the staging release of the RC (6ef1834 or the later tip that PR-A copies) with every switch off, in one statement (section 4). Only what is **live at deployment** needs acceptance here: the publishing refinement, the follow source suppression, the reserved official names and legacy points unchanged with `clique_loyalty` off | Founder | open |
| A2 | Real backend evidence for the live journeys (definition of done, PR #204): publishing progress states (`scripts/e2e/publishing-journey.sh` is not in CI; run it locally or record a hosted staging check), and legacy earning with `clique_loyalty` off after 20270116000000 (database tests 620, 625 and check 082 in CI; staging itself may no longer show it if `clique_loyalty` was turned on there, which records the handover) | Claude runs, founder records | publishing: passed locally Dec 4 (57 checks, real local Supabase with all 76 migrations), founder may add a hosted check; legacy: covered by CI database tests |
| A3 | PR-A (into `main`): tree exactly the accepted `staging` tip, every commit verified, the six CI checks green, Production compatibility on today's schema included | Claude builds, founder merges | ready to build; the local sweep on today's schema is in section 2 |
| A4 | A current backup or restore point recorded (Supabase, Database, Backups) and 2FA confirmed on GitHub and Supabase | Founder | open |
| A5 | post-media redeployed to member Production at the PR-A commit and verified **before** any EXT migration (the held list makes it a precondition: account deletion reporting must know the `focus_areas`, `creator_signals` and `discover_settings` kinds) | Founder | open |
| A6 | The out of order release of 20261225000000: mode `verify`, then `apply`. The workflow exists only once PR-A is on `main` | Founder | open |
| A7 | PR-B merged after A6 and before the EXT plan; its CI green (its Production compatibility job then sweeps the intermediate state) | Claude prepares, founder merges | list changes prepared on branch `claude/production-release-recording` (draft, not opened); its test re-pinning is still to do (section 4.2) |
| A8 | The EXT plan lists exactly the 15; the apply passes `members-run-checks.sh --require-all` (041, 059 to 082) | Founder | open |
| A9 | PR-C merged after the apply (raises `appliedThrough`, removes the 32 EXT entries, records post-media); its CI Production compatibility job is the post-release sweep | Claude prepares after the apply, founder merges | run locally ahead of time (section 2) |

Not deployment blockers under the founder's principle (moved from 31's
release list): the staging `CLASSIFY_WORKER_KEY` secret and classify-posts
verification (31 R2: classify-posts is never deployed to member Production in
this release and `content_classification` stays off), and the staging Gate 1
settings (31 R1: they govern `staging`, not the Production path). Both are in
list C.

### B. Blockers to activating each capability (none delays deployment)

| Switch or capability | What must happen first |
|---|---|
| `reading_sessions` | reading rule v1 approved (`reading-v0` is not); privacy notice covers reading signals |
| `creator_profiles` | creator background consent wording (24, gap 3); notice; a taxonomy version loaded and activated on Production |
| `focus_areas` | the 149 pending mappings (pilot batches first); the cultural community tier; consent and high sensitivity wording after counsel; notice; a taxonomy version; a Production form of the post-media readiness gate |
| `member_preferences` | `focus_areas` first; screens exist but members see nothing new under the scope freeze |
| `goal_discover` | `focus_areas` and `member_preferences`; Discover ranking parameters approved (`dr-0.1` is not); Discover activity wording |
| `observed_summary_consent` | `creator_profiles`; P18 wording after counsel; the cultural community tier |
| `clique_loyalty` | loyalty values, budgets, cooldown and integrity combinations approved; economics E1 to E7; the nine mandatory loyalty acceptance criteria and the hosted run of `staging-loyalty-acceptance.sql`; Rewards Rules update; **its own founder authorization of the legacy handover**, because turning it on even briefly retires legacy content issuance for every member until an owner restore. Points stay simulated; real rewards stay paused |
| `content_classification`, `label_proposals`, `classification_outcomes` | classify-posts on member Production (a reviewed change to the deploy guards, which refuse it today), worker key, schedule; mappings |
| `classification_real_provider` | paid AI (D03): provider terms in writing, model, prices, retention, evaluation; never for verification |
| `taxonomy_delegated_review` | a named mapping review delegate |
| Official account | `ops.setup_official_account`, its own founder step |
| External registration, real rewards, policy publication, ads | each its own decision; unchanged by this release |
| Audience privacy minimum | approve `aud-priv-0.1` (5, provisional); the provisional value is already protective |

### C. Not blocking, deferred

* The four migrations that stay held (1.3).
* Staging: `CLASSIFY_WORKER_KEY` and a second Verify Edge Functions run; Gate 1 settings (ruleset, environment limited to `staging`).
* Browser journeys for loyalty paused and pending chips, the paused legacy state and the "+X" float (PR #204 audit gaps; all behind `clique_loyalty`).
* A Control Center loyalty reconciliation page (SQL only today).
* Requiring signed commits on `main` (an option; squash merges are signed).
* Rolling back stream T alone is refused by design (chain 16, 15, 14, 13, 12).
* The docs branch taxonomy test that still asserts Ask is proposed.
* Adding the publishing journey to CI.

## 4. Tooling: what changes, and when

### 4.1 Why the held list does not change on this branch

The held list, the RPC guard and the compatibility sweep all compute "what
member Production has" as the unheld migrations up to `appliedThrough`.
20261225000000 is older than `appliedThrough`, so the moment its held line goes,
both checks treat the official account as applied. If that change reached
`staging`, PR-A would carry it to `main` before the out of order apply, and
the CI checks would pass a frontend against a schema Production does not have.
So the release lists change in **PR-B, merged only after step 4** (as 26
section 9 and 31 section 2.4 require), and `appliedThrough` changes in **PR-C,
only after step 7** (docs/RELEASE-GOVERNANCE.md). The held guard itself
(`scripts/db/members-held-guard.mjs`) needs no change: the release unit passes
it as it stands.

This branch adds the proof instead, on copies of the lists:

* `scripts/members-workflows.test.mjs`: the release unit is accepted with
  exactly four held; the normal apply pushes exactly the 15; the 15 alone are
  refused; every 2027 migration on the branch is in the release, so a new
  one fails the test until this document and the release are updated.
* `scripts/check-rpc-compat.test.mjs`: PR-B makes exactly the 8 official
  entries stale, PR-C exactly the 40 of the 16 released migrations, and
  nothing else is ahead of Production afterwards except the waitlist.

### 4.2 PR-B, prepared on `claude/production-release-recording` (not opened)

On top of this branch. Opened into `main` by Claude right after step 2,
rebased on the PR-A merge commit (M1), merged by the founder at step 5:

* `supabase/members-held-migrations.txt`: the 16 lines removed; four remain.
* `supabase/members-independent-migrations.txt`: the 16 added, each "released
  to member Production with the integrated SP-MVP-EXT-001 unit" (and for
  20261225000000 "out of order by scripts/db/members-out-of-order-release.mjs"),
  switches off, with the founder's authorization date filled in when opened.
* `config/rpc-ahead-of-production.json`: the 8 official entries removed.
* `appliedThrough` unchanged.

The branch holds the list changes only (one commit, marked draft). With them,
17 existing tests fail, all because they describe the pre-release state, not
because a rule breaks: the pinned held list, the hold rule fixtures that use
the EXT migrations as their held examples, the RPC tests pinned to the
official entries, and the out of order release suite, which run on the
repository's own lists. Before PR-B is opened, those tests move to a fixture
that restores the pre-release lists (the rules and assertions stay as they
are). That is more than the "pins only" that 26 and 31 expected.

The out of order release suite also shows why the order is enforced by the
tooling itself: at a commit with PR-B, `members-out-of-order-release.mjs`
**refuses** 20261225000000 ("it replaces public.app_set_profile_details, which
the newer 20270108000000 (applied on member Production) also defines: applying
it out of order would regress 20270108000000", and the same for
20270116000000). So step 4 must run at M1, before PR-B, as planned.

### 4.3 PR-C, after the apply

`appliedThrough` to 20270116000000; the 32 EXT entries the guard names
removed; the post-media deployment and its verify run in
`config/function-deployments.json`; the apply evidence in
docs/MEMBER-PRODUCTION.md. Prepared only once the apply is recorded.

## 5. The founder's deployment steps

Every database run starts from **Actions** on branch `main`, with
`expected_commit` the full SHA of `main` at that moment and
`confirm_project_ref` `brfdqkondnnzsguailcc`, and needs one
**`members-production`** environment approval. `main` must not move between
steps 3 and 4.

**The authorization (one message, before step 0):**

> I accept the staging release of `<RC commit>` and authorize its deployment
> to member Production with every SP-MVP-EXT-001 switch off: the merge of
> PR-A into `main`; post-media to member Production at that commit; the out of
> order release of 20261225000000 (schema only, the official account not set
> up); PR-B; the member Production apply of the 15 migrations 20270104000000
> to 20270116000000; PR-C. 20261223000000, 20261224000000, 20261226000000 and
> 20261227000000 stay held. `clique_loyalty` stays off, so the legacy handover
> is not recorded; activating it later needs its own authorization. No switch
> is turned on, no reward is made real, no paid AI is called, no policy is
> published and external registration is not changed. A current backup point
> is confirmed.

| Step | Action (workflow, inputs) | Expect | Stop if |
|---|---|---|---|
| 0 Preflight | Backup point and 2FA (A4). Claude: PR-A green, commits verified, `git diff <accepted staging tip> <PR-A head>` empty, `node scripts/e2e/production-smoke.mjs --phase pre-database --expect-commit <current main>` | all pass | any fails |
| 1 Baseline (optional) | **Deploy database to member Production**, mode `check` | "Not yet applied: none", 20 held, checks passed | any error |
| 2 Frontend | **Merge PR-A** (squash). Vercel builds `main` (M1) for app.splitpost.ca | deployment Ready; smoke `--phase pre-database --expect-commit <M1>`; manual checks: sign in, every tab opens, publish a text post and leave Create while it publishes, My Split unchanged, audience sources show no count below 5 | Vercel instant rollback, stop |
| 3 post-media | **Deploy database to member Production**, mode `check` at M1 (its run id is the evidence); on your computer at M1: `node scripts/functions/deploy.mjs deploy --target member-production --function post-media --commit <M1> --operator founder --db-check-run <id> --confirm "DEPLOY post-media TO brfdqkondnnzsguailcc"`; then **Verify Edge Functions** (`member-production`, `post-media`, `deployed`, M1, the printed version) | verify passes; `post-media-ready.mjs check --source-root <export of M1>` names the three kinds | `deploy.mjs rollback` to a49e48c7, stop |
| 4 Official account schema | **Release a held migration to member Production out of order**, mode `verify`, version 20261225000000; then mode `apply`, `confirm_phrase` `RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER`, `backup_confirmed` true | "Verified ... can be applied out of order now"; then "Applied: 20261225000000 in one transaction and recorded; 24 objects created, 7 definitions replaced, nothing else changed"; 26 section 9 step 6 queries (0 rows set up, 7 triggers) | any refusal: nothing changed, stop. After apply, a failed query: `rollback-verify`, then `rollback` |
| 5 PR-B | **Merge PR-B** (main becomes M2) | CI green | do not merge on red; Production is consistent meanwhile |
| 6 EXT plan | **Deploy database to member Production**, mode `plan` at M2 | "Not yet applied": exactly 20270104000000 to 20270116000000 (15); dry run "Would push" them in order | anything else listed: stop |
| 7 EXT apply | the same workflow, mode `apply` at M2, `confirm_phrase` `APPLY TO MEMBER PRODUCTION`, `backup_confirmed` true | "Every migration is applied."; checks with `--require-all` pass; twelve switches false; `select retired_at from sim.legacy_handover` is null | a failed migration: the CLI stops at that file (each file is its own transaction); switches are off; Claude reads the log; fix forward |
| 8 PR-C and final check | **Merge PR-C** (M3); mode `check` at M3 | "Not yet applied: none"; 4 held; 72 recorded; checks passed; smoke `--phase post-database --expect-commit <M3>` | Claude investigates; switches stay off |

Approvals: 3 merges; 6 or 7 environment approvals (step 1 optional); 1
deploy command; 1 verify run.

Between steps 4 and 5 the normal workflow's `check` mode fails with "the hold
was bypassed" (20261225000000 recorded while still held). That is expected and
is why PR-B follows step 4 directly.

### Rollback by step

| Step | Undo | Possible until |
|---|---|---|
| 2 Frontend | Vercel, project `splitpost-app`, Deployments, the previous Production deployment, Instant Rollback (then promote again later); or a revert PR | always: the earlier frontend works on every later schema |
| 3 post-media | `deploy.mjs rollback --target member-production --function post-media --commit a49e48c7...` with its phrase | before 20270104100000 is recorded |
| 4 Out of order | if PR-B is merged, revert it first (the script plans against the lists of the commit it runs at); then `rollback-verify`, then `rollback` with `REMOVE 20261225000000 FROM MEMBER PRODUCTION` | step 7 or any official account setup |
| 5 PR-B | revert PR | before step 7 |
| 7 EXT apply | switches stay off; fix forward by a new reviewed migration; a database restore is the last resort and loses member data written after the restore point | n/a |
| 8 PR-C | revert PR (it only records) | always |

**Point of no return:** step 7 recorded. From then 20261225000000 can no longer
be removed and the EXT schema stays.

## 6. Findings that bear on safety

None of the 16 turns a switch on, makes a reward real, calls paid AI or
publishes a policy. What a reviewer should know:

1. **Live at apply, not behind a switch:** 20261225000000's reserved names
   guard; 20270115000000's follow source suppression; 20270116000000's
   rewritten legacy award path (equivalent while `clique_loyalty` is off and
   no handover is recorded), integrity scan source, `app_set_focus_intents`
   refusal and the relaxed over-limit check. These touch points (simulated,
   not money) and publishing paths; their evidence is in CI (checks 041, 081,
   082; tests-local 620, 625; the Browser and Production compatibility jobs).
2. **Triggers on hot tables:** the release adds triggers on `social.posts`
   (classification enqueue and delete, label proposals, loyalty hidden),
   `sim.video_sessions` and `ops.feature_switches`. Each returns at once while
   its switch is off; the post enqueue trigger also swallows its own errors.
3. **Turning `clique_loyalty` on is one way** for legacy content issuance. Not
   part of this release; it needs its own authorization (list B).
4. **Order matters:** PR-B before step 4 would make CI check the frontend
   against a schema Production lacks; `appliedThrough` before step 7 would do
   the same. Both are prevented by keeping them out of `staging` until then.
5. **The out of order script refuses 20261225000000 at a commit where the
   EXT migrations are no longer held** (they redefine `app_set_profile_details`
   after it). Run step 4 at M1, never after PR-B.
6. **`main` does not have the out of order workflow yet;** it arrives with
   PR-A, so step 4 cannot run before step 2.
7. **Staging may not show legacy behaviour with the switch off any more** if
   `clique_loyalty` was turned on there for the loyalty validation (the
   handover is then recorded on staging). The equivalence evidence for
   Production is the CI database tests, not staging.
