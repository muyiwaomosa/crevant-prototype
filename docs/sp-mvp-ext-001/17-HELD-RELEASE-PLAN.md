# SP-MVP-EXT-001: held release plan and staging readiness (17)

Branch `claude/ext-held-guard`, from `claude/ext-integration` (8d76188).
Founder direction of Dec 3 (second message), section 10: keep the six new
database changes as one coordinated held release, make sure the revised guard
cannot let a dependent migration bypass a held prerequisite, and present the
exact staging action.

Nothing here touched member Production, staging, `main`, Vercel, a hosted
database or a GitHub workflow. Every result below comes from local databases
(a throwaway PostgreSQL 16 and a local Supabase stack, project `heldguard-stg`,
ports 5642x) and from temporary copies of the migration folder.

## 00. Integration 3 update (`claude/ext-integration-3`, head 08517e3)

Round 3 is integrated on `claude/ext-integration-3` (status and evidence:
`28-INTEGRATED-STATUS-R3.md`): stream T (20270112000000), L (20270113000000),
A (20270114000000), O (the out of order procedure, no migration) and R (the
independent staging release, no migration). The **new head is 08517e3**; it
replaces integrated head B (020faff) as the commit to release to staging, now
through the protected `staging` branch (20-STAGING-RELEASE-STRUCTURE.md, PR
from `claude/ext-integration-3-promote`), not a merge to `main`.

### 00.1 The held set and its closure

Thirteen held migrations, 20270104000000 to 20270114000000, all in
`supabase/members-held-migrations.txt` and asserted in
`scripts/members-workflows.test.mjs`. `heldDependencies()` now pins, for
round 3:

| Version | Stream | Needs (held) | Switches (created off) | Checks |
| --- | --- | --- | --- | --- |
| 20270112000000 taxonomy review and privacy | T | 20270104000000, 20270104100000, 20270104200000, 20270105000000, 20270106000000, 20270108000000, 20270109000000, 20270110000000, 20270111000000 | `taxonomy_delegated_review` | 077, 078 |
| 20270113000000 loyalty structure and integrity | L | **20261225000000**, 20270106000000, 20270110000000 | none | 075, 076 |
| 20270114000000 classification fails closed | A | 20270105000000, 20270109000000 | none | 079, 080 |

Closures: T's and L's are all ten of rounds 1 and 2 plus 20261225000000 (T's
because its `app_features` now names every switch and it replaces
`discover.member_targets`; L's through C2); A's is only B2's (the stream A
foundations, 20270105000000, 20270106500000, 20270109000000), so the fail
closed gate can go with classification alone. Tested release units: each
round 3 migration on top of the ten plus the official account; A with B2's
unit; T alone refused (it names switches and replaces an object it does not
own).

### 00.2 Staging

One push of the thirteen (staging holds 20261225000000). Local dry run on a
stack at staging's 61 migrations (`int3-ext`, ports +3700): membership gate
`gate_pending=false`, pending exactly the thirteen; 57 checks passed before;
CLI 2.122.1 `db push --dry-run` "Would push" the thirteen in order; `db push
--yes` applied them; all 79 checks passed after; migration list 74 and 74;
the twelve SP-MVP-EXT switches false; no table grant to `anon` or
`authenticated` in `taxonomy`, `focus`, `intel`, `signals` or `discover`.

Staging rollback order, newest first: classification fail closed, loyalty
structure, taxonomy review (restores `app_features` and
`discover.member_targets` exactly as 20270110000000 and 20270111000000 wrote
them), then the round 2 and round 1 chain of section 6 (tested as one chain:
`rollback-test.sh`, 240 passed).

### 00.3 Member Production

Unchanged in kind: the round 3 migrations need the official account through
their closure (except A), so the member Production release still needs the
out of order change for 20261225000000, now prepared and rehearsed by stream
O (26-OFFICIAL-ACCOUNT-RELEASE.md; rehearsal 53 passed in integration 3).
post-media must be redeployed first; it must now also report the
`discover_settings` deletion register kind (20270112000000).

## 0. Integration 2 update (`claude/ext-integration-2`)

Streams A2 (20270108000000), B2 (20270109000000), C2 (20270110000000) and D
(20270111000000) are now integrated with the guard, the six and SP-UX-002's
publishing refinement (status: `18-INTEGRATED-STATUS.md`). This section
replaces the "to be pinned" parts below; sections 1 to 5 stay as the history
of the first six.

### 0.1 The full held set and its dependency closure

All ten are held for member Production (`supabase/members-held-migrations.txt`,
asserted in `scripts/members-workflows.test.mjs`); every switch is created
off. `heldDependencies()` now pins:

| Version | Stream | Needs (held) | Switches (created off) | Checks |
| --- | --- | --- | --- | --- |
| 20270104000000 taxonomy foundation | A | 20270104100000, 20270104200000 | none | 059 |
| 20270104100000 member focus store | A | 20270104000000 | `focus_areas` | 060 |
| 20270104200000 creator profile store | A | 20270104000000 | `creator_profiles` | 061 |
| 20270105000000 classification queue | B | none | `content_classification` | 062, 063 |
| 20270106000000 reading sessions | C | 20270104100000, 20270104200000, 20270105000000 | `reading_sessions` | 064, 065 |
| 20270106500000 integration | A, B, C | 20270104000000, 20270104200000, 20270105000000 | none | 066 |
| 20270108000000 member preferences | A2 | **20261225000000**, 20270104000000, 20270104100000, 20270104200000, 20270105000000, 20270106500000 | `member_preferences`, `observed_summary_consent` | 067, 068 |
| 20270109000000 classification corrections | B2 | 20270104000000, 20270105000000, 20270106500000 | `label_proposals`, `classification_outcomes`, `classification_real_provider` | 069, 070 |
| 20270110000000 Clique loyalty engine | C2 | **20261225000000**, 20270104100000, 20270104200000, 20270105000000, 20270106000000, 20270108000000, 20270109000000, 20270111000000 | `clique_loyalty` | 071, 072 |
| 20270111000000 Discover ranking | D | 20270104000000, 20270104100000, 20270104200000, 20270105000000, 20270108000000 | `goal_discover` | 073, 074 |

Closure: the loyalty engine's closure is **all ten plus 20261225000000** (the
official account, BL-009): 20270108000000 replaces
`public.app_set_profile_details` after 20261225000000 replaced it (R1) and
calls `social.official_onboarding_follow` (R2); 20270110000000 calls
`social.is_official` (R2). 20270110000000 needs the NEWER 20270111000000
because its `app_features` names `goal_discover`. So:

* **Staging**: the ten, as one push. Staging already holds 20261225000000
  (it holds every migration through 20261231920000), so the unit is closed.
* **Member Production**: the ten plus 20261225000000 are the smallest unit
  containing round 2 (test: releasing the ten alone gives exactly those three
  problems; with 20261225000000 none). 20261225000000 is older than the
  independent migrations already recorded there, so releasing it is the out
  of order change of section 2.4 (not built; its own reviewed change). Units
  that need no official account: A; B; A + B + integration; A + B + C;
  the six; the six plus 20270109000000 (B2).

### 0.2 Can staging receive this without a merge to `main`?

* **Database: no, not through the reviewed workflow.** Both jobs of
  `deploy-db-staging.yml` carry `if: github.ref == 'refs/heads/main'`; a
  `workflow_dispatch` run uses the workflow file of the branch it is started
  from, and every branch has that line, so a run from
  `claude/ext-integration-2` is skipped. Independently, the GitHub `staging`
  environment allows only `main` as a deployment branch
  (docs/STAGING-DATABASE.md), so no other ref can read `STAGING_DATABASE_URL`.
  Changing either is a workflow or environment change (yours, reviewed); not
  proposed here. The only route without `main` is you running the pinned CLI
  by hand from your computer (`supabase db push --db-url <staging>` with the
  head checked out), which skips the workflow's guards (target check,
  membership gate, approved list, throwaway test run). Not recommended.
* **Frontend: technically yes.** The staging app (`splitpost-app`, Preview)
  builds the `staging` branch, whatever commit it holds; the rule that
  `staging` only ever moves to reviewed, merged `main` commits is a process
  rule (docs/STAGING-ACCEPTANCE.md), not a technical one. Moving `staging` to
  the integrated head before the database would serve inert modules (every
  new call has a fallback, `config/rpc-ahead-of-production.json`), but it
  breaks that rule, so it needs your explicit say.
* **What a merge to `main` deploys to member Production.** `splitpost-app`'s
  Production (app.splitpost.ca) builds `main`, so any merge to `main` ships
  the frontend to members: the round 1 and 2 client modules, all inactive (the
  database answers the switches off or the functions are absent, and each
  call falls back), plus the publishing refinement, which is live UI. The
  member Production database is untouched: `deploy-db-members-production.yml`
  runs only by hand, and even then leaves every held migration out. The
  Production compatibility sweep (this frontend against a database at member
  Production's schema) is the proof that the inactive code is harmless there;
  its result is in `18-INTEGRATED-STATUS.md`.


* **A real bypass existed in the revised rule (bd5b3db).** It looked only at
  held migrations OLDER than each independent one. PL/pgSQL bodies are not
  resolved when they are created, so a pushed migration could call an object
  that only a NEWER held migration creates: it applies cleanly everywhere and
  fails only when called on member Production. No pushed migration does this
  today, but the held set itself has the forward pattern (20270104000000's
  `app_taxonomy` reads the switches of the newer 20270104100000 and
  20270104200000), so a partial release would have passed. Fixed: rule R2
  below looks at held migrations of every age, and a test reproduces the
  bypass with a synthetic migration and shows the bd5b3db rule accepting it.
* **Five further gaps closed**: names assembled from pieces
  (`'intel.' || 'post_labels'`), columns a held migration adds, feature switch
  and constraint values a held migration adds, existing objects a held
  migration replaces (Production runs the pushed migration against the earlier
  definition), and static constraint rewrites that an out of order release
  would apply on top of a pushed migration. An existence check
  (`to_regclass`, `to_regprocedure`, ...) in the same function body is the one
  accepted way to reach a held object.
* **The six have real needs between them.** Stream A (20270104000000,
  20270104100000, 20270104200000) needs itself as a whole; the classification
  queue (20270105000000) needs nothing (it reaches the newer
  `taxonomy.classifier_snapshot` only behind an existence check); the
  integration migration (20270106500000) and reading sessions
  (20270106000000) each need A and B. The guard refuses any release that is
  not closed under these.
* **A pre-existing failure fixed.** `scripts/db/members-workflow-test.sh`
  (run by the member Production workflow before every mode, check included)
  failed 15 assertions on `claude/ext-integration`: it expected one held
  check per held migration, but 20270105000000 and 20270106000000 have two
  each. It now counts held checks (13). Without the fix, merging the
  integrated head to `main` would have stopped every member Production
  database run at "Verify migrations".
* **The staging workflow applies only from `main`.** `deploy-db-staging.yml`
  runs its jobs only when `github.ref == 'refs/heads/main'`, and the `staging`
  environment is limited to `main` with you as required reviewer. So the held
  migrations reach staging only once the integrated head is merged to `main`.
  Merging also ships the inert client modules to the member app on `main`
  (every new RPC is in `config/rpc-ahead-of-production.json` with its
  fallback); member Production's database is untouched because the six are
  held there. This is the one founder authorization in section 6.
* **Dry run passed.** On a local stack holding exactly what staging holds
  (61 migrations, through 20261231920000), the pinned CLI 2.122.1 planned and
  pushed exactly the six, in order; all 65 staging checks passed before and
  after; the six staging rollbacks ran newest first (check, then apply), the
  checks passed at 61, the six were pushed again and the checks passed again.

## 2. The guard: every path, and what now refuses it

`scripts/db/members-held-guard.mjs` holds the rules; `scripts/members-workflows.test.mjs`
runs them on the repository (no problems) and on temporary copies with
synthetic migrations (each must be refused). The earlier specific checks in
that test are unchanged.

Background. Member Production receives every unheld migration. An independent
migration (`supabase/members-independent-migrations.txt`) is newer than some
held ones and is pushed anyway, so on member Production it runs without them,
and, once an older held migration is released, before it. Staging and every
fresh database run the whole chain in version order.

### 2.1 An independent migration uses or redefines a held migration's object

| Path | Before (bd5b3db) | Now |
| --- | --- | --- |
| Redefines (creates, replaces, alters) an object an OLDER held migration defines | refused | refused (R1) |
| Redefines an object a NEWER held migration replaces (the `app_features` case) | allowed | allowed: the held one runs after it everywhere and was written on top of it |
| Uses an object only an OLDER held migration creates, by its plain name | refused | refused (R2) |
| Uses an object only a NEWER held migration creates (PL/pgSQL body) | **allowed: the bypass** | refused (R2). Test: `20261231930000` calling `taxonomy.versions` |
| Uses a held object through a name built from pieces | allowed | refused (R2) |
| Uses a held object behind an existence check on that exact name (`to_regclass`, `to_regprocedure`, `to_regproc`, `to_regnamespace`, `to_regtype`, `is null` or `is not null`) in the same function body | allowed for newer held ones only | accepted for any age by R2 (the pattern 20261231500000 uses for the official account and 20270105000000 for the classifier snapshot); the older bd5b3db loop, kept unchanged, still refuses plain names of older held objects. A check in another body does not count (test) |
| Uses a column a held migration adds to an existing table | not checked (a hand check for `matched_category` only) | refused (R2). Test: `ads.impressions.matched_category` (20261226000000) |
| Uses a feature switch or a constraint value only a held migration adds | not checked | refused (R2). Test: `ops.feature_on('reading_sessions')` |
| Uses schemas, sequences, types, materialized views, tables created with `if not exists`, objects created inside DO blocks | not seen | seen by `footprint()` (R1, R2) |

R2's value check matches words, not meanings. One reviewed entry in
`REVIEWED_VALUE_USES` (scripts/db/members-held-guard.mjs) clears a single
pair, with a test that the guard raises exactly that pair without it:
`feedback_recognition` in 20270126000000 is the feature switch that migration
adds to `ops.feature_switches` itself (created off), while the held
20270126400000 adds the same word as a point action to `sim.point_rules`. No
released migration reads or writes a point rule or ledger entry with that
action (SP-UX-002 v1.3 Groups A and B release, December 10, 2026).

### 2.2 A held migration redefines an object a later pushed one uses

Staging tests the pushed migration against the held definition; member
Production runs it against the earlier one. Rule R3 refuses any such use
unless the pair is reviewed in `REVIEWED_REDEFINITION_USES`, and even then
only when the signature is identical (function arguments and result, view
columns; compared mechanically). Test: a pushed `20270107000000` that reads
`public.app_features()` (replaced by the held 20270106000000) is refused; a
reviewed view whose held definition adds a column is refused.

The repository has three reviewed objects, all from the held official account
(20261225000000), used by ten independent migrations:

| Object | Held change | Why Production gives the same answer |
| --- | --- | --- |
| `social.visible_members` | adds a union branch for `social.official_account` | that table exists only with 20261225000000; same columns |
| `social.listed_members` | the same | the same |
| `ops.connections(timestamptz, timestamptz)` | one extra condition excluding the official account | nothing to exclude without it; same arguments and result |

### 2.3 A held migration depends on another held one released separately

Releasing a held migration removes its line from the held list. Because
20261223000000 to 20261227000000 stay held and are older,
`scripts/db/members-subset.sh` then requires the released one to be listed as
independent, so R1 to R4 apply to it against every held migration that is
left, older and newer. Tests (temporary copies):

* 20270104100000 alone: refused, it uses `taxonomy.nodes` (20270104000000).
* 20270106000000 alone: refused, it names three switches it does not create.
* 20270104000000 alone: refused, `app_taxonomy` reads the `focus_areas` and
  `creator_profiles` switches of the NEWER 20270104100000 and 20270104200000
  (fail safe, since `ops.feature_on` answers false for a missing switch, but
  a real need; the bd5b3db rule could not see it).
* 20270106500000 without 20270104200000: refused.
* 20270105000000 alone: accepted. `intel.taxonomy_snapshot` returns null
  unless `to_regprocedure('taxonomy.classifier_snapshot()')` exists, so the
  worker gets no taxonomy and classifies nothing.
* A alone; A with B and the integration migration; all six: accepted.

`heldDependencies()` lists what each held migration needs; the test pins it.

### 2.4 Out of order: `supabase db push` and `--include-all`

Neither the plan nor the apply step of `deploy-db-members-production.yml`
passes `--include-all`, so the pinned CLI stops when a pending migration is
older than the newest recorded one. Today that is fail closed: releasing
20261223000000 to 20261227000000 after the independent ones, or one of the six
after a later stream, is refused by the CLI, not forced. The test now asserts
`--include-all` is absent. When that release is wanted it is its own reviewed
change, and two rules protect it in advance:

* R1: no pushed migration redefines what an older held one defines, so the
  held one running later on Production cannot overwrite a newer definition.
* R4: every shared check constraint a pushed migration rewrites is rewritten
  by any older held migration only dynamically (read with
  `pg_get_constraintdef`, then widened). A static list in the held migration,
  applied later, would drop the pushed migration's values. All six held
  migrations widen dynamically (`feature_switches_feature_check`,
  `content_actions_action_check`, `deletion_register_*`,
  `integrity_flags_kind_check`, `admin_events_action_check`). Test: a held
  static rewrite with a later dynamic widening is refused.

That reviewed change must also rehearse in Production order (the unheld set,
then the released ones), because `scripts/db/members-workflow-test.sh` applies
in version order.

Prepared for 20261225000000 (the official account), round 3 stream O:
`26-OFFICIAL-ACCOUNT-RELEASE.md`, `scripts/db/members-out-of-order-release.mjs`
and its rehearsal `scripts/db/members-out-of-order-release-test.sh` (one named
migration, one transaction, no `--include-all`; not applied anywhere hosted).

### 2.5 The member Production plan and apply steps

* The plan, the apply and the throwaway rehearsal all build the same folder
  (`members-subset.sh prepare ... all`), which leaves out every held migration
  and names them in the log; the pending list (`members-pending-migrations.sh`)
  skips them and fails closed if one is already recorded ("the hold was
  bypassed"). Unchanged; asserted.
* The shared checks of held migrations (059 to 066) are reported as held by
  `members-run-checks.sh`, so `--require-all` does not demand them.
* New: every migration from 20270104000000 on (the reserved streams
  20270108000000 to 20270111000000 included) must be held until an authorized
  release; a stream that forgets its line fails the test.

### 2.6 Limits

The rules read SQL text. They do not see references made through `search_path`
(every function here sets `search_path = ''`, and the existing tests require
schema-qualified names) or names computed from data. Behaviour assumptions
beyond the signature are reviewed by a person (the table in 2.2), and the
rehearsal on a throwaway database (`members-workflow-test.sh`, which applies
the unheld set and runs every member check) remains the second, independent
line.

## 3. Rules for streams A2, B2, C2 and D

* Each migration is held (one line, reason, its stream) and added to the held
  list asserted in `scripts/members-workflows.test.mjs`.
* `public.app_features` is replaced by the newest migration that adds a
  switch, naming every switch so far (20270106000000 does this now). A stream
  that adds a switch replaces it again, starting from the last definition.
* Constraint lists are widened dynamically (the 20261231900000 pattern), never
  rewritten statically (R4).
* Expected needs: A2 (preferences) on A; B2 (classification) on B and the
  integration migration; C2 (loyalty engine) on C; D (discover) on A and
  possibly B. Each joins the release unit of what it needs; the guard refuses
  anything else.

## 4. Integrated migration and dependency plan

| Version | Stream | Needs (held) | Switch (created off) | Shared check |
| --- | --- | --- | --- | --- |
| 20270104000000 taxonomy foundation | A | 20270104100000, 20270104200000 (switch names in `app_taxonomy`) | none | 059 |
| 20270104100000 member focus store | A | 20270104000000 | `focus_areas` | 060 |
| 20270104200000 creator profile store | A | 20270104000000 | `creator_profiles` | 061 |
| 20270105000000 classification queue | B | none (`taxonomy.classifier_snapshot` only behind an existence check) | `content_classification` | 062, 063 |
| 20270106000000 reading sessions | C | 20270104100000, 20270104200000, 20270105000000 (switch names in `app_features`) | `reading_sessions` | 064, 065 |
| 20270106500000 integration | A, B, C | 20270104000000, 20270104200000, 20270105000000 | none | 066 |
| 20270108000000 to 20270111000000 | A2, B2, C2, D | pinned in section 0.1 (with 20261225000000) | each its own | 067 to 074 |

Release units (each closed under its needs): **A**; **B**; **A + B +
integration**; **A + B + C**; **all six**. Reading sessions cannot go without
B only because `app_features` names `content_classification`;
`ops.feature_on` returns false for a missing switch, so this is fail safe, and
a reviewed exception would allow C before D03 if wanted (not built).

### Staging (all six together, now)

Version order in one `supabase db push`, as section 5 shows. Staging never
reads the hold.

### Member Production (later, its own authorization)

Recommended: **one release of the six**, after D03, so classification and the
integration migration are not split from the rest. If D03 is late, release A
first (it needs nothing else), then B, integration and C together.

1. **post-media first.** Redeploy `post-media` to member Production at the
   release commit (`scripts/functions/deploy.mjs deploy --target member-production
   --function post-media ... --db-check-run <id>`), then verify it with
   `verify-functions.yml`. Reason: `svc_deletion_register_unreported` returns
   the oldest 200 unreported rows, and the deployed post-media skips any
   `focus_areas:changed` row without marking it. Once 200 such rows existed,
   every pass would return the same 200 and account, post and comment
   deletions would never be reported. The new post-media reports them
   (`REPORTED_CHANGES`) and works unchanged against a database without the
   focus store.
2. A reviewed PR that removes the released lines from
   `supabase/members-held-migrations.txt`, lists them in
   `supabase/members-independent-migrations.txt` (20261223000000 to
   20261227000000 stay held and are older), and updates the held and
   independent lists asserted in the test. The guard then checks R1 to R4
   against everything still held.
3. `deploy-db-members-production.yml` plan, then apply. The six are newer than
   everything recorded (20261231920000), so no out of order push is needed,
   provided no later stream was released first.
4. All four switches stay off until separate decisions.

20261223000000 to 20261227000000 are a separate unit (20261227000000 needs
20261225000000) and need the out of order change of section 2.4.

### Rollbacks

* **Staging**: `scripts/db/staging-rollback-*.sql`, newest first:
  intelligence-integration, reading-sessions, classification-queue,
  creator-profile-store, member-focus-store, taxonomy-foundation. Each has a
  check mode and a phrase (`REMOVE STAGING ...`), refuses if a later migration
  is recorded or data would be lost (a loaded taxonomy version, a recorded
  backfill), and keeps every member, post and other switch. Run in full on the
  staging mirror (section 5). Once a release reaches staging, the reserved
  streams' rollbacks come first.
* **Member Production**: no rollback script, by design. Every capability is
  behind a switch created off, so the first response is to leave or turn the
  switch off (`app_founder_set_switch`); a defect is fixed forward by a new
  reviewed migration. post-media can be rolled back with `deploy.mjs rollback`
  to an approved entry in `config/function-deployments.json`, but only before
  20270104100000 reaches Production (section 4, step 1).

## 5. Staging readiness

### The workflow

| Item | Value |
| --- | --- |
| Workflow | "Deploy database to staging", `.github/workflows/deploy-db-staging.yml` |
| Ref | `main` only: both jobs have `if: github.ref == 'refs/heads/main'`; run from any other branch, they are skipped and nothing is applied |
| Inputs | `mode`: `plan` (default, dry run), `apply`, or `check`; `confirm_project_ref`: `kpudeppgokpjhvaqrprn` |
| Approval gate | the GitHub `staging` environment: limited to `main`, you as required reviewer (docs/WAITLIST.md, docs/STAGING-DATABASE.md). The second job waits for your approval before it can read `STAGING_DATABASE_URL` |
| Before staging is touched | `test-guards.sh`, `check-approved-migrations.sh`, and `scripts/db/test.sh` (every migration and check on a throwaway PostgreSQL 16) |
| Staging steps | target check (`verify-staging-target.sh`); membership gate (`staging-membership-gate.sh`; apply refused while 20261122000000 is pending); approved list; pinned CLI 2.122.1; `supabase db push --dry-run`; `supabase db push --yes`; every `supabase/tests/*.sql`; `supabase migration list` |
| What it applies | every approved migration not yet recorded on staging, held ones included (staging never reads the hold; asserted). Today: exactly the six |

### What would refuse the new migrations

* Not on `main`: the jobs are skipped (no error, nothing applied).
* `supabase db push` has no `--include-all`: if staging already recorded any
  version newer than 20270104000000 (a later stream, or a hand-applied
  change), the push stops. The plan step shows this before anything changes.
* A checksum not in `supabase/approved-migrations.sha256`: refused (all six
  are approved; `check-approved-migrations.sh` passes).
* 20261122000000 pending on staging: apply refused (staging is activated, so
  not expected).
* Nothing else in the workflow names or filters these migrations.

### Edge Functions on staging

* **post-media**: changed by stream A (the `focus_areas:changed` deletion
  register pair). On staging it is not urgent: with `focus_areas` off no
  member can write focus rows, so no register rows appear. Redeploy it before
  `focus_areas` is ever turned on in staging, by
  `node scripts/functions/deploy.mjs deploy --target staging --function post-media --commit <main commit> --operator <label> --confirm "DEPLOY post-media TO kpudeppgokpjhvaqrprn"`
  on your computer (your `supabase login`; the commit must be on `main` and
  checked out), then "Verify Edge Functions" (`staging`, `post-media`,
  `deployed`, the commit, the version the script printed).
* **classify-posts**: not deployable today. `deploy.mjs` accepts only
  `avatar`, `post-media` and `waitlist-bridge`, and refuses any project
  holding a function it does not expect, so a hand deploy would also block
  later post-media deploys to staging. It is not needed while
  `content_classification` is off. Smallest change, when the stand-in provider
  should run on staging: add `classify-posts` to the staging deployable and
  expected lists in `deploy.mjs` (never member Production), to
  `verify-functions.yml` and `verify.mjs`, and a `[functions.classify-posts]`
  entry in `supabase/config.toml`; the worker key goes in Vault
  (`scripts/db/schedule-classification.sql`). Not built here.

### Local dry run (done)

| Step | Result |
| --- | --- |
| `scripts/db/test-guards.sh` | 154 passed |
| `scripts/db/check-approved-migrations.sh` | passed |
| `scripts/db/test.sh` (all 67 migrations, 65 shared checks, local tests, concurrency tests) on PostgreSQL 16 | passed |
| `scripts/db/members-workflow-test.sh` (member Production sequence, held ones left out, pooler included) | 101 passed (15 failed before the held check count fix) |
| Staging mirror: local stack at 20261231920000 (61 migrations, as staging) | |
| `staging-membership-gate.sh`, mode apply | `gate_pending=false`; pending: exactly the six |
| 65 staging checks before the push | passed |
| `supabase db push --dry-run` (CLI 2.122.1) | "Would push" the six, in version order |
| `supabase db push --yes` | the six applied |
| 65 staging checks | passed |
| `supabase migration list` | 67 local, 67 remote |
| Six rollbacks newest first (check, then apply), checks at 61, push again, checks | all passed |

### Expected result and verification queries

The run ends with "Staging security and separation checks passed" and a
migration list whose last six rows are 20270104000000 to 20270106500000 on
both sides. Read only queries (I run them through the workflow's `check` mode
evidence or a read-only session you open; expected values from the mirror):

```sql
select feature, enabled from ops.feature_switches
 where feature in ('focus_areas','creator_profiles','content_classification','reading_sessions') order by 1;
-- four rows, all false
select nspname from pg_namespace where nspname in ('taxonomy','focus','intel') order by 1;
-- focus, intel, taxonomy
select count(*) from taxonomy.versions;                       -- 0 (nothing loaded)
select count(*) from intel.classification_jobs;               -- 0 (switch off: nothing enqueued)
select count(*), bool_or(approved) from sim.reading_rules;    -- 1, false (unapproved illustrative rule)
select count(*) from information_schema.role_table_grants
 where table_schema in ('focus','intel','taxonomy') and grantee in ('anon','authenticated');  -- 0
select count(*) from supabase_migrations.schema_migrations where version >= '20270104000000';  -- 6
```

## 6. Your staging action

**One authorization: "Release integrated head B to staging."** It covers the
steps below, which only you can take (each is founder-only by design), and
authorizes me to move the `staging` branch to the same commit.

**B (the exact commit)**: the head of `claude/ext-integration-2`,
**020faff** (the integration of the guard, A2, B2, C2, D and the
publishing refinement on `claude/ext-integration` 8d76188, which is based on
`main` 271fdf5). The only commit after it on the branch records this hash in
the documentation; either commit gives the same migrations and code.

Steps (about ten minutes):

1. **Merge** a pull request of B into `main` (I open it when you say so, with
   the checks green; none is open). `main` then equals B's tree. This is the
   step that deploys to member Production: `splitpost-app` builds `main` for
   app.splitpost.ca, so members get the inert round 1 and 2 client modules and
   the publishing refinement (live UI). Member Production's database is
   untouched: every SP-MVP-EXT migration is held and
   `deploy-db-members-production.yml` runs only by hand.
2. **Actions, "Deploy database to staging", Run workflow**: branch `main`,
   mode `plan` first, then `apply`, `confirm_project_ref`
   `kpudeppgokpjhvaqrprn`. **Approve** the `staging` environment when asked.
3. Before `focus_areas` or `member_preferences` is switched on in staging:
   deploy post-media to staging from `main` (command in section 5; it reports
   the `focus_areas` and `creator_signals` register kinds) and run "Verify
   Edge Functions".

**A main merge is required** for the database (section 0.2). Without one, only
the frontend could reach staging, by moving `staging` to B against the
"merged main only" rule; I do not do that unless you say so.

**Expected**: the plan lists exactly the ten migrations 20270104000000 to
20270111000000, in order; the apply applies them; all 73 checks pass ("Staging
security and separation checks passed"); the migration list shows 71 on both
sides; all eleven SP-MVP-EXT switches are off (`app_features` names them);
nothing changes for members on staging until a switch is turned on. This is
exactly what the local dry run of section 7 showed.

**After** (me): read the run log and report it; move `staging` to B without
force (`git checkout -B stg-move origin/staging; git merge --no-ff --no-commit -s ours B; git read-tree -u --reset B; git commit; git push origin stg-move:staging`);
smoke test the staging site (Home, Discover, profile, Settings, Create; the
new modules answer "unavailable" while switched off); record the evidence
here. If anything fails, I stop and give you the staging rollback order:
discover-ranking, clique-loyalty, classification-corrections,
member-preferences, then the six of section 4 (each with a check mode and its
phrase; tested as one chain).

## 7. Evidence

### Integration 2 (`claude/ext-integration-2`, all ten held migrations)

* `node --test scripts/*.test.mjs`: 353 passed (the hold rules with the ten
  and the closure above; releasing the ten without 20261225000000 gives
  exactly three problems).
* `test-guards.sh` 154 passed; `check-approved-migrations.sh` 71 approved and
  unchanged; `check-rpc-compat.mjs` passed (41 ahead of Production, each
  allowlisted with its fallback).
* `scripts/db/test.sh` on a fresh PostgreSQL 16: 71 migrations, 73 shared
  checks, 156 local test files, concurrency tests: passed.
* `members-workflow-test.sh`: 101 passed. It had 38 failures on the merged
  set: A2's change to check 008 named `taxonomy.selection_limit` directly,
  which PL/pgSQL plans even when an earlier condition is false, so the check
  failed where the held taxonomy is absent (every member Production run).
  Fixed by reading it through EXECUTE behind the existence check.
* `rollback-test.sh` (the whole chain, newest first, on a fresh local stack
  with two accounts): 231 passed, 0 failed; the four new rollbacks 15, 17,
  15 and 16 checks. The chain needs at least one account in the database
  (several refusals are proved by writing a member's row).
* Production compatibility sweep (`production-schema-compat.sh`, project
  `int2-compat`, ports +3300): 136 of 136.
* **Staging dry run** (local stack `int2-ext` holding staging's 61 migrations
  through 20261231920000, matching `origin/staging`): staging's 57 checks
  passed before; membership gate `gate_pending=false`, pending exactly the
  ten; approved list passed; CLI 2.122.1 `db push --dry-run` "Would push" the
  ten in version order; `db push --yes` applied them; all 73 checks passed
  after; migration list 71 local and 71 remote; the eleven switches false; no
  table grant to `anon` or `authenticated` in `taxonomy`, `focus`, `intel`,
  `signals` or `discover`.

### Earlier (the six)


* `node --test scripts/members-workflows.test.mjs`: 70 passed. The hold rules
  on the repository (no problems) and nine synthetic cases on temporary
  copies: R2 newer held (with the bd5b3db rule shown accepting it), names from
  pieces, a guard in another body, switch values, columns; R1; R3 three ways;
  R4; release units and the pinned dependency graph.
* `node --test scripts/*.test.mjs`: 346 passed; `check-rpc-compat.mjs` passed (27 ahead of Production, all allowlisted).
* Database results: section 5 (`test-guards.sh` 154 passed; `test.sh`
  passed; `members-workflow-test.sh` 101 passed; staging mirror push, 65
  checks, rollback cycle and second push passed).
