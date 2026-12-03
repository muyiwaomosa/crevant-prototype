# SP-MVP-EXT-001: out of order release of the official account (26)

Branch `claude/ext-official-account-release`, from `claude/ext-integration-2`
(2b255e0). Stream O. Founder direction of Dec 3 (third message), section 8:
prepare and test the out of order official account migration procedure now.
**No Production application is authorized.** Nothing here touched member
Production, staging, `main`, Vercel, a hosted database, a GitHub workflow or a
paid API. No new migration; 20261225000000 and every held migration are
unchanged. The workflow below is a proposal for stream R (who owns
`.github/workflows`); this branch holds it only as a test fixture.

## 0. Summary

* **The problem.** Member Production records 15 migrations newer than
  20261225000000 (20261228000000 to 20261231920000). The pinned CLI refuses
  to push it without `--include-all` (seen on the rehearsal stack:
  `Found local migration files to be inserted before the last migration on
  remote database ... supabase/migrations/20261225000000_official_account.sql`),
  and the member Production workflow never passes `--include-all`, which would
  push every older pending migration rather than one.
* **The procedure.** `scripts/db/members-out-of-order-release.mjs` applies
  exactly this one approved file with `psql` in one transaction and records it
  the way the CLI does, after a static dependency plan and read-only checks of
  the target, with a before and after catalog comparison inside the
  transaction. It refuses everything else (section 3).
* **Tested.** On a local Supabase stack shaped like member Production (the
  identity marker provisioned first, then the applied set pushed by the pinned
  CLI, waitlist logins locked, ads off) with 40 accounts and their posts,
  follows, likes, comments, saves, reposts, shares, Cliques, first-time setup,
  Connection Points and waitlist rows:
  `scripts/db/members-out-of-order-release-test.sh` 53 passed, 0 failed;
  `scripts/members-out-of-order-release.test.mjs` 67 passed, 0 failed.
* **Round 2 on top.** After the procedure, the round 2 ten are newer than
  everything recorded, so the pinned CLI pushes exactly the ten **without**
  `--include-all`, and `members-run-checks.sh --require-all` passes (059 to 074
  run). The resulting schema equals one built in version order from the same
  migrations.
* **Rollback.** Possible, and tested byte for byte against the pre-release
  schema, only until the official account is set up or a migration that needs
  it (20261227000000 or round 2) is recorded. After that: fix forward.

## 1. What 20261225000000 needs, creates, replaces and touches

From `node scripts/db/members-out-of-order-release.mjs plan --version 20261225000000`
(no database; the same output opens every mode):

| | |
| --- | --- |
| File | `supabase/migrations/20261225000000_official_account.sql`, sha256 `975f93c1fcabaadbda1a00dd3048327c247460df0bf074b177dc48303a3b5b68` (approved) |
| Needs | 21 earlier migrations, all applied on member Production: 20261106000000 to 20261219000000 (profiles, membership, the social core, standing and enforcements, Connection Points, the North Star, media, activation). Each must be recorded and each object present. |
| Needs held migrations | none (20261223000000, 20261224000000 and 20261226000000 are not needed) |
| Creates | 24 objects: `social.official_account`, `official_posts`, `official_deliveries`, `official_auto_follows`, `ops.official_actions`, the founder and member functions (`app_official_*`, `app_founder_official_*`, `ops.setup_official_account`) and helpers; 7 triggers (`profiles_official_names` on `public.profiles`, `member_access_not_official` on `ops.member_access`, `clique_members_not_official`, `support_intents_not_official`, `points_ledger_not_official` on `sim.points_ledger`, and two append-only triggers on its own log) |
| Replaces | `social.listed_members`, `social.visible_members` (20261206000000); `ops.connections`, `public.app_founder_overview` (20261210000000); `public.app_feed_items_page` (20261202000000); `public.app_founder_activation` (20261219000000); `public.app_set_profile_details` (20261123000000) |
| Newer applied migrations that redefine any of them | **none**, so nothing applied later is regressed. The held 20270108000000 replaces `app_set_profile_details` again, after it (round 2). |
| Newer applied migrations that use what it replaces | ten, each through a reviewed pair with an identical signature (`REVIEWED_REDEFINITION_USES` in `scripts/db/members-held-guard.mjs`): `social.visible_members` (20261230000000 to 20261231910000), `social.listed_members` (20261231910000), `ops.connections` (20261228000000, 20261230000000, 20261231800000). They get the same rows until an official account exists. |
| Newer applied migrations that read it behind an existence check | 20261231400000, 20261231500000, 20261231700000: their official account branches start answering (the official account is left out of resurfacing, Discovery and Home), and stay inert until it is set up. |
| Hold rules once released | R1 to R4 pass with 20261225000000 moved from the held list to the independent list (and with the round 2 ten released too). |

## 2. Why not `--include-all`, `migration repair` or a hand-run file

* `db push --include-all` pushes every pending migration older than the
  newest recorded, not one; on member Production the held list keeps the others
  out of the folder, but the workflow would then have to build a special
  folder, and the CLI gives no in-transaction comparison or drift check.
* `supabase migration repair --status applied` only writes the history row; the
  SQL would still have to run separately (two steps, not atomic).
* Running the file by hand in the SQL editor gives no history row, no hash
  check and no record.

The procedure runs the file and writes the row in **one** transaction, so
either both happen or neither.

## 3. The mechanism and its safeguards

`scripts/db/members-out-of-order-release.mjs <mode> --version 20261225000000`
(modes `plan`, `verify`, `apply`, `rollback-verify`, `rollback`), with
`MEMBERS_PRODUCTION_DATABASE_URL` for every mode but `plan`.

Refuses, changing nothing (each refusal tested; **R** = rehearsal on the
database, **U** = unit test):

| Refusal | Test |
| --- | --- |
| any version but 20261225000000 (the other held ones, round 2, an applied one) | U, R |
| file missing, duplicated, misnamed, not in `approved-migrations.sha256`, or a different sha256 | U |
| transaction control, a psql command, or a statement that cannot run in a transaction in the file | U |
| it uses an object only another held migration creates | U |
| a newer applied migration redefines what it replaces (would regress it), creates what it creates, uses what it replaces without a reviewed same-signature pair, or rewrites a shared constraint it rewrites statically | U |
| the hold lists are invalid, or the hold rules fail once it is released | U |
| a URL naming staging or the waitlist project, or no URL | U, R |
| no migration history; an unknown version recorded; another held migration recorded (the hold was bypassed) | U, R |
| an earlier migration or a needed object missing | U, R |
| nothing newer recorded (then it is not out of order: use the normal plan and apply); a newer migration member Production should not have | U |
| an object or trigger it creates already exists (a partial or hand-made change) | U, R |
| drift: a function it replaces is not byte for byte the body its last migration wrote (a hand-made hotfix would be overwritten) | U, R |
| a wrong or missing phrase (apply and rollback have different phrases) | U, R |
| inside the transaction: the history changed since verify (a concurrent push), or it was recorded meanwhile | in the SQL, before the file runs |
| inside the transaction: any pre-existing function, view, table, trigger, constraint, policy or schema other than the seven it replaces changes, is removed, or changes grants or owner | in the SQL, after the file runs; rolled back |

Ordering safeguards inside `apply`:

1. A private copy of the file is hashed again against the approved hash; the
   copy is what runs.
2. One transaction: `lock_timeout` 10 s, an advisory lock, then the history
   table locked in exclusive mode, so no `db push` or second run can record
   anything meanwhile.
3. The newest recorded version must still be the one `verify` saw.
4. A catalog snapshot (every function body and settings, view definition,
   table columns, trigger, constraint, policy, schema, grant and owner outside
   the system schemas) before and after the file: only the seven replaced
   objects may change. **Later migrations stay authoritative**: today none of
   them redefines anything it touches (section 1), and if one ever did, the
   static plan refuses before and this comparison refuses inside.
5. The history row (version, name, the file as its statements) in the same
   transaction; commit; then the state is read again and must be "applied".

A failure at any point rolls back everything (rehearsed: a failure injected
after the migration and the history row leaves schema, data and history
exactly as before).

## 4. Existing-data compatibility

The release adds tables and functions and replaces seven definitions; it
writes no member data. Rehearsed on representative data:

* Data unchanged by the release: checksums of accounts, profiles, membership,
  posts, follows and follow events, likes, comments, saves, reposts, shares,
  Cliques, first-time setup, Connection Points and waitlist rows are equal
  before and after, and after a rollback.
* Members who finished first-time setup **before** the release are not made
  to follow anything (the automatic follow happens only at first completion,
  and only once an official account exists).
* Names: an existing name that reads as "splitpost" is kept and the member can
  keep editing their profile; changing to such a name, or another member
  taking one, is refused (`username_reserved`, `display_name_reserved`, which
  the frontend already words). `verify` reports how many such names exist.
* With an official account set up locally (not part of this release): a
  member finishing setup follows it and gets the welcome post in their own
  "From Splitpost" slot; Home (`app_home_feed_page` and `app_feed_items_page`)
  leaves official posts out; liking and saving an official post awards no
  Connection Points.
* `supabase/tests-members/001_member_production.sql` and every shared check
  pass with the recording lists (`members-run-checks.sh --require-all`, check
  041 included), after the waitlist rows are removed (member Production holds
  none; 001 enforces it). The frontend needs no change: every official RPC is
  already in `config/rpc-ahead-of-production.json` with its fallback.

## 5. Idempotency

A second `apply` when 20261225000000 is recorded and every object and replaced
definition is in place prints

```
Already applied: 20261225000000 is recorded and every object and replaced definition is in place. Nothing was done.
```

and exits 0 (also once round 2's 20270108000000 has replaced
`app_set_profile_details` again). Recorded but incomplete or changed exits 1
("investigate"). Rehearsed with and without official account data.

## 6. Rollback limitations

| Situation | Reversible? | How |
| --- | --- | --- |
| Applied, official account **not** set up, nothing newer that needs it | **Yes**, tested: the schema equals the pre-release dump byte for byte, data and history unchanged | `rollback-verify` (rehearses in a transaction that is rolled back), then `rollback` with `REMOVE 20261225000000 FROM MEMBER PRODUCTION`. It reuses the restore-and-remove section of the tested `scripts/db/staging-rollback-official-account.sql` verbatim and checks every restored function body against the earlier migration files. |
| The official account set up, or any official post, delivery, automatic follow or action recorded | **No** (refused) | Removing it would delete member-visible records and the append-only action log, and leave members following an account that no longer exists. Fix forward with a reviewed migration. |
| 20261227000000 or any round 2 migration recorded (they need it) | **No** (refused) | Fix forward. |
| Names refused while it was applied | Nothing to undo | A refusal writes nothing. |
| Connection Points not written for interactions with the official account | Cannot be restored | Only possible after setup, which already blocks rollback. |
| The recording PR | Revert it together with a rollback | Otherwise the member workflow fails closed (pending list). |

## 7. Proposed workflow (for stream R and integration)

A **separate** workflow rather than a fifth mode of
`deploy-db-members-production.yml`: it never contains `db push`, so the
existing rule "db push runs only in the plan and apply modes" stays exact and
the two cannot be confused. It shares the member Production queue
(`deploy-database-members-production`), so it never runs alongside a plan or
apply. Proposed path: `.github/workflows/deploy-db-members-production-out-of-order.yml`.
Stream R added it there unchanged in behaviour on `claude/ext-staging-release`
(it reaches `staging` with B, and `main` with B's merge; not the CI-only PR,
because it needs B's held guard: 20-STAGING-RELEASE-STRUCTURE.md Gate 1);
`scripts/members-out-of-order-release.test.mjs` checks 16 rules on it (each
shown to catch a deliberate break) and that this section is the file verbatim,
and `scripts/staging-release-workflows.test.mjs` classifies it as a member
Production workflow that refuses every staging ref and project. The repository's environment
settings need no change (it uses the existing `members-production`
environment, its required reviewer and secrets).

New file `.github/workflows/deploy-db-members-production-out-of-order.yml`:

```yaml
name: Release a held migration to member Production out of order
# Stream O's procedure, added by stream R unchanged in behaviour. Its rules are
# tested in scripts/members-out-of-order-release.test.mjs and
# scripts/staging-release-workflows.test.mjs; its text is
# docs/sp-mvp-ext-001/26-OFFICIAL-ACCOUNT-RELEASE.md section 7.
run-name: member database out of order ${{ inputs.mode }} ${{ inputs.version }} at ${{ inputs.expected_commit }}

# The MEMBER Production Supabase project only. One named held migration
# (scripts/db/members-out-of-order-release.mjs RELEASES: 20261225000000, the
# official Splitpost account) is applied with psql in ONE transaction and
# recorded, because member Production already records newer migrations and
# the CLI's `db push` without --include-all refuses it. This workflow never runs
# db push and never passes --include-all (which would push every older pending
# migration, not one).
#
# It never runs automatically: the founder starts it by hand from the Actions
# tab, on main, at an exact commit, types the project reference, and approves
# the GitHub "members-production" environment.
#
# Modes:
#   verify           (default) Read only: the target, the identity marker, the
#                    release plan and the database checks. Changes nothing.
#   apply            Applies and records the migration in one transaction.
#                    Phrase: RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER
#   rollback-verify  Rehearses the rollback in a transaction that is rolled back.
#   rollback         Removes it again, only while nothing depends on it (no
#                    official account set up, no migration that needs it).
#                    Phrase: REMOVE 20261225000000 FROM MEMBER PRODUCTION
# apply and rollback also need confirmation that a backup or restore point exists.
#
# The same safeguards as deploy-db-members-production.yml: owner only, main
# only, the reviewed commit, the environment's secrets only, the target and
# identity checks first, full TLS verification, approved migrations only, the
# throwaway rehearsal first, and the SAME queue, so it can never run while a
# member Production plan or apply runs.

on:
  workflow_dispatch:
    inputs:
      mode:
        description: "verify = read only (default). apply = release it. rollback-verify = rehearse the rollback. rollback = remove it."
        type: choice
        options:
          - verify
          - apply
          - rollback-verify
          - rollback
        default: verify
        required: true
      version:
        description: "The held migration to release out of order (only one is allowed)"
        type: choice
        options:
          - '20261225000000'
        default: '20261225000000'
        required: true
      expected_commit:
        description: "The full commit SHA you reviewed (must equal the commit this run uses)"
        type: string
        required: true
      confirm_project_ref:
        description: "Type the member Production project reference to confirm"
        type: string
        required: true
      confirm_phrase:
        description: "apply: RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER. rollback: REMOVE 20261225000000 FROM MEMBER PRODUCTION"
        type: string
        required: false
      backup_confirmed:
        description: "For apply and rollback: a current backup or restore point exists for the member Production project"
        type: boolean
        default: false
        required: false

permissions:
  contents: read

concurrency:
  group: deploy-database-members-production
  cancel-in-progress: false

env:
  # Pinned Supabase CLI, the same version as the member Production workflow (the rehearsal only).
  SUPABASE_CLI_VERSION: 2.122.1

jobs:
  # No environment on purpose: this job sees only repository and organization
  # secrets, never the members-production environment's.
  secret-scope:
    name: Refuse member Production secrets stored outside their environment
    if: github.ref == 'refs/heads/main' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner
    runs-on: ubuntu-latest
    timeout-minutes: 2
    env:
      PGSSLMODE: verify-full
      PGSSLROOTCERT: ${{ github.workspace }}/config/certs/supabase-root-2021-ca.crt
      REQUIRE_VERIFY_FULL: '1'
    steps:
      - name: Refuse if a member Production secret exists at repository or organization level
        env:
          OUTSIDE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}
          OUTSIDE_MARKER: ${{ secrets.MEMBERS_DB_IDENTITY_MARKER }}
          OUTSIDE_FOUNDER: ${{ secrets.MEMBERS_FOUNDER_ACCOUNT_ID }}
        run: |
          if [ -n "$OUTSIDE_URL$OUTSIDE_MARKER$OUTSIDE_FOUNDER" ]; then
            echo "::error::A member Production secret is set at repository or organization level. Only the members-production environment may hold it. Delete that secret. Nothing was done."
            exit 1
          fi

      - name: The run is at the reviewed commit, and the mode and phrase agree
        env:
          EXPECTED_COMMIT: ${{ inputs.expected_commit }}
          RUN_COMMIT: ${{ github.sha }}
          MODE: ${{ inputs.mode }}
          VERSION: ${{ inputs.version }}
          PHRASE: ${{ inputs.confirm_phrase }}
          BACKUP: ${{ inputs.backup_confirmed }}
        run: |
          set -euo pipefail
          [[ "$EXPECTED_COMMIT" =~ ^[0-9a-f]{40}$ ]] || { echo "::error::expected_commit must be a full 40 character commit SHA. Nothing was done."; exit 1; }
          [ "$EXPECTED_COMMIT" = "$RUN_COMMIT" ] || { echo "::error::This run uses $RUN_COMMIT, not the reviewed commit $EXPECTED_COMMIT. Nothing was done."; exit 1; }
          [ "$VERSION" = 20261225000000 ] || { echo "::error::Only 20261225000000 may be released out of order. Nothing was done."; exit 1; }
          case "$MODE" in
            verify|rollback-verify) ;;
            apply) [ "$PHRASE" = "RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER" ] || { echo "::error::apply needs the phrase RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER. Nothing was done."; exit 1; } ;;
            rollback) [ "$PHRASE" = "REMOVE 20261225000000 FROM MEMBER PRODUCTION" ] || { echo "::error::rollback needs the phrase REMOVE 20261225000000 FROM MEMBER PRODUCTION. Nothing was done."; exit 1; } ;;
            *) echo "::error::Unknown mode. Nothing was done."; exit 1 ;;
          esac
          if [ "$MODE" = apply ] || [ "$MODE" = rollback ]; then
            [ "$BACKUP" = "true" ] || { echo "::error::$MODE needs confirmation that a current backup or restore point exists. Nothing was done."; exit 1; }
          fi
          echo "Mode $MODE for $VERSION at $RUN_COMMIT"

  verify-migrations:
    name: Verify the release on throwaway databases
    needs: secret-scope
    if: github.ref == 'refs/heads/main' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner
    runs-on: ubuntu-latest
    timeout-minutes: 40
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Guard tests (target checks and approved list)
        run: scripts/db/test-guards.sh
      - name: Only approved, unchanged migrations are present
        run: scripts/db/check-approved-migrations.sh
      - name: The member Production migration sets are as approved
        run: scripts/db/members-subset.sh verify
      - name: The release procedure's own tests
        run: node --test scripts/members-out-of-order-release.test.mjs
      - name: The release plan (no database)
        env:
          VERSION: ${{ inputs.version }}
        run: node scripts/db/members-out-of-order-release.mjs plan --version "$VERSION"
      - name: Install the pinned Supabase CLI
        run: |
          set -euo pipefail
          npm install --no-save --no-audit --no-fund --prefix "$RUNNER_TEMP/supabase-cli" "supabase@${SUPABASE_CLI_VERSION}"
          echo "$RUNNER_TEMP/supabase-cli/node_modules/.bin" >> "$GITHUB_PATH"
          installed="$("$RUNNER_TEMP/supabase-cli/node_modules/.bin/supabase" --version | tr -d '[:space:]')"
          [ "$installed" = "$SUPABASE_CLI_VERSION" ] || { echo "::error::Expected Supabase CLI $SUPABASE_CLI_VERSION but found $installed."; exit 1; }
      - name: The release rehearsed end to end on a throwaway local stack shaped like member Production
        run: scripts/db/members-out-of-order-release-test.sh

  members-production:
    name: ${{ inputs.mode == 'apply' && 'Release out of order to member Production' || inputs.mode == 'rollback' && 'Remove it from member Production' || 'Read-only release checks on member Production' }}
    needs: verify-migrations
    if: github.ref == 'refs/heads/main' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner
    runs-on: ubuntu-latest
    timeout-minutes: 20
    environment: members-production
    env:
      PGSSLMODE: verify-full
      PGSSLROOTCERT: ${{ github.workspace }}/config/certs/supabase-root-2021-ca.crt
      REQUIRE_VERIFY_FULL: '1'
    steps:
      - uses: actions/checkout@v4

      - name: Verify the target is the approved member Production project (connects to nothing)
        env:
          MEMBERS_PRODUCTION_DATABASE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}
          MEMBERS_PROJECT_REF: ${{ vars.MEMBERS_PROJECT_REF }}
          CONFIRM_PROJECT_REF: ${{ inputs.confirm_project_ref }}
        run: scripts/db/verify-members-target.sh

      - name: Verify the database identity marker (the first connection; read only)
        env:
          MEMBERS_PRODUCTION_DATABASE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}
          MEMBERS_DB_IDENTITY_MARKER: ${{ secrets.MEMBERS_DB_IDENTITY_MARKER }}
          PGCONNECT_TIMEOUT: '15'
        run: scripts/db/verify-members-identity.sh

      - name: Only approved, unchanged migrations are present
        run: scripts/db/check-approved-migrations.sh

      - uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: The release (the script refuses anything but this one migration, and re-verifies before it writes)
        env:
          MEMBERS_PRODUCTION_DATABASE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}
          MODE: ${{ inputs.mode }}
          VERSION: ${{ inputs.version }}
          PHRASE: ${{ inputs.confirm_phrase }}
          PGCONNECT_TIMEOUT: '15'
        run: |
          set -euo pipefail
          case "$MODE" in
            verify|rollback-verify) node scripts/db/members-out-of-order-release.mjs "$MODE" --version "$VERSION" ;;
            apply|rollback) node scripts/db/members-out-of-order-release.mjs "$MODE" --version "$VERSION" --confirm "$PHRASE" ;;
          esac

      - name: Member Production checks, and the shared checks for what is applied
        env:
          MEMBERS_PRODUCTION_DATABASE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}
          PGCONNECT_TIMEOUT: '15'
        run: scripts/db/members-run-checks.sh
```

## 8. Founder authorization (exact wording)

To be given only when the release is wanted; **not** given by this package:

> I authorize the out of order release of migration 20261225000000 (the
> official Splitpost account and official distribution, UX-004-05) to member
> Production, by the "Release a held migration to member Production out of
> order" workflow at commit `<SHA>`, following
> docs/sp-mvp-ext-001/26-OFFICIAL-ACCOUNT-RELEASE.md, with a current backup
> confirmed. This authorizes the schema release only: the official account is
> not to be set up and nothing is to be published as it.
> 20261223000000, 20261224000000, 20261226000000, 20261227000000 and the
> SP-MVP-EXT-001 migrations stay held.

Typed phrases: apply `RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER`;
rollback `REMOVE 20261225000000 FROM MEMBER PRODUCTION`.

## 9. Steps, expected outputs and verification

**Before (reviewed changes, no Production access):**

1. Merge to `main`: this procedure (scripts, fixture, document) and stream
   R's workflow file from section 7. Nothing deploys differently: no frontend
   or migration change.
2. Prepare, but do not merge, the **recording PR**:
   * `supabase/members-held-migrations.txt`: remove the 20261225000000 line;
   * `supabase/members-independent-migrations.txt`: add
     `20261225000000 UX-004-05 official account and official distribution (BL-009): released to member Production OUT OF ORDER by scripts/db/members-out-of-order-release.mjs, founder authorization of <DATE> (docs/sp-mvp-ext-001/26-OFFICIAL-ACCOUNT-RELEASE.md); the official account itself is not set up there (a separate founder step); independent of the held 20261223000000, 20261224000000 and 20261226000000; 20261227000000 stays held and needs it`;
   * `config/rpc-ahead-of-production.json`: remove the eight entries the RPC
     guard then names as stale (`app_official_account`, `app_official_feed`,
     `app_official_dismiss`, `app_founder_official_status`,
     `app_founder_official_audience_count`, `app_founder_official_publish`,
     `app_founder_official_edit`, `app_founder_official_withdraw`);
   * `scripts/members-workflows.test.mjs` and `scripts/check-rpc-compat.test.mjs`:
     the pinned held lists and `heldDependencies()` map without 20261225000000
     (checked on a copy: nine tests pin it, all pins only; the hold rules pass);
   * `appliedThrough` in `config/member-production-schema.json` stays
     20261231920000 (20261225000000 is older and becomes part of the applied
     set when its held line goes).
   It is merged **after** the apply, not before: merged first, the RPC guard
   and the compatibility sweep would treat it as applied while member
   Production lacks it.

**At the founder's gate (member Production):**

3. Run the workflow, mode `verify`, at the merged commit. Expected (abridged):
   ```
   Hold rules R1 to R4 once released: pass
   Target: PostgreSQL 17.x; 56 migrations recorded, newest 20261231920000
   Existing data: <n> active members, <n> profiles, <n> posts, <n> follows, <n> finished first-time setup
   supabase db push would refuse it: 15 newer migration(s) are recorded (20261228000000 to 20261231920000).
   Verified: 20261225000000 can be applied out of order now. Nothing was changed.
   ```
   then the member Production checks pass. Any `::error::refused` line stops
   here; nothing was changed. (56 is member Production's applied set today,
   `appliedSet()` in `scripts/check-rpc-compat.mjs`.)
4. The founder gives the section 8 authorization and confirms a backup or
   restore point.
5. Run mode `apply` with the phrase and `backup_confirmed`. Expected:
   ```
   Applied: 20261225000000 in one transaction and recorded; 24 objects created, 7 definitions replaced, nothing else changed.
   ```
   then the checks, including `Running supabase/tests/041_official_account.sql`.
6. Verification queries (SQL editor, read only):
   ```sql
   -- recorded once, out of order, with its statements
   select version, name, cardinality(statements) from supabase_migrations.schema_migrations
   where version >= '20261225000000' order by version limit 2;
   -- expected: 20261225000000 | official_account | 1, then 20261228000000

   -- nothing set up, nothing delivered, nobody made to follow it
   select (select count(*) from social.official_account) as account,
          (select count(*) from social.official_posts) as posts,
          (select count(*) from social.official_deliveries) as deliveries,
          (select count(*) from social.official_auto_follows) as auto_follows,
          (select count(*) from ops.official_actions) as actions;
   -- expected: 0 | 0 | 0 | 0 | 0

   -- the seven guards are in place
   select count(*) from pg_trigger where not tgisinternal and tgname in
     ('profiles_official_names', 'member_access_not_official', 'clique_members_not_official',
      'support_intents_not_official', 'points_ledger_not_official',
      'official_actions_no_update', 'official_actions_no_truncate');
   -- expected: 7

   -- the other held migrations are still not recorded
   select version from supabase_migrations.schema_migrations
   where version in ('20261223000000', '20261224000000', '20261226000000', '20261227000000') or version >= '20270101000000';
   -- expected: no rows
   ```
   Then a second `apply` run is optional and must print `Already applied`.
7. Merge the recording PR. Until it is merged, the existing member Production
   workflow stops at its pending step with "20261225000000 is held for member
   Production ... but is already recorded there: the hold was bypassed"
   (rehearsed). That is the intended fail closed window; do not run the other
   workflow in between.
8. Run `deploy-db-members-production.yml` in `check` mode. Expected:
   `Not yet applied on member Production: none`, the held list without
   20261225000000, and `Member Production checks passed`.

**Later, separately authorized:** setting up the official account
(`ops.setup_official_account`, owner only, in the SQL editor); releasing
20261227000000 (it needs 20261225000000 and is also older than the recorded
independent migrations, so it would need its own entry in `RELEASES`, its own
review and its own authorization); the round 2 ten (normal plan and apply, no `--include-all`, rehearsed in
section 10 of the test).

## 10. Evidence

| Gate | Result |
| --- | --- |
| `scripts/db/members-out-of-order-release-test.sh` (stack `splitpost-oor`, ports +7400) | 53 passed, 0 failed |
| `node --test scripts/members-out-of-order-release.test.mjs` | 67 passed, 0 failed |
| `tsc -b` | clean |
| `vitest run` | 1559 passed, 3 skipped (73 files, 1 skipped) |
| `node --test scripts/*.test.mjs` | 420 passed, 0 failed |
| `scripts/db/test-guards.sh` | 154 passed, 0 failed |
| `node scripts/check-rpc-compat.mjs` | green (56 migrations through 20261231920000; 41 ahead, each allowlisted) |
| `scripts/db/test.sh` (throwaway PostgreSQL 16) | Database checks passed |
| `scripts/db/members-workflow-test.sh` | 101 passed, 0 failed |
| `scripts/db/integration.sh`, then `scripts/db/rollback-test.sh` (own stack `splitpost-oor-full`, ports +7600) | 135 passed; 231 passed, 0 failed |
| `scripts/e2e/production-schema-compat.sh` (`splitpost-oor-compat`, +7500) | 136 of 136 |
| the same sweep with the recording lists (20261225000000 in the applied set; `splitpost-oor-compat2`, +7700) | 136 of 136; the official account calls answer instead of falling back |
| the recording PR's list edits on a copy | hold rules pass; nine tests fail only on their pinned held lists, and the RPC guard names the eight stale entries (section 9, step 2) |

## 11. Limits

* The static plan reads SQL text (as the hold guard does); dynamic SQL built
  from data is not seen. The in-transaction catalog comparison is the second,
  independent line.
* Views are compared by presence and by the catalog comparison, not against
  their earlier text (PostgreSQL rewrites view text); functions are compared
  byte for byte.
* The rehearsal applied member Production's foundation and activation sets
  by `db push`, not by the activation workflow's single transaction; the
  resulting schema is the same (the member workflow test covers that path).
* `pg_dump` comparisons leave out `env_identity` (the marker exists only on the
  out of order stack) and `test_support` (local test helpers).
