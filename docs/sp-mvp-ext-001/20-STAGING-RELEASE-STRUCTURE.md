# SP-MVP-EXT-001: independent staging release structure (20)

Founder direction of Dec 3, section 1: staging deploys from a protected
`staging` branch, independently of member Production. This document gives the
exact settings to click, the secrets inventory, the founder actions (two
gates), and the threat review. Branch: `claude/ext-staging-release`
(integrated head B plus this change). CI-only branch for `main`:
`claude/ext-staging-release-ci`.

**Integration 3 update.** The release that goes to staging is now the round 3
integrated head on `claude/ext-integration-3` (**08517e3**: integrated head B
plus round 3 streams T, L, A and O and this structure, R), promoted by
`claude/ext-integration-3-promote`, which **supersedes**
`claude/ext-staging-release-promote` (c62985f; do not open a PR from it). The
CI-only branch for `main` is unchanged (`claude/ext-staging-release-ci`,
7ed20f2). Status and evidence: 28-INTEGRATED-STATUS-R3.md.

Nothing here touches `main`, `staging`, Vercel, a hosted database, GitHub
settings or a paid API. Claude prepared it; the founder applies it.

## 1. What changes, in one table

| Area | Before | After |
| --- | --- | --- |
| Staging database (`deploy-db-staging.yml`) | runs from `main` only | runs from `refs/heads/staging` only, owner only; a new first job (`release-commit`) and a gate step before any secret is read |
| The seven other staging workflows (member access, photo cleanup check and schedule, remove pg_net, review fixture, waitlist admin, waitlist rollback) | `main` only (two of them with no owner check) | `staging` only, owner and re-run owner, gate step after checkout |
| Staging Edge Functions (`deploy.mjs`, founder's computer) | commit must be on `main` | commit must be the current tip of `staging`, which must pass the same gate |
| classify-posts | not deployable anywhere | staging only, stand-in provider, no provider key; refused for member Production in `deploy.mjs`, `ledger.mjs`, `deploy-record.mjs` and `verify.mjs` |
| post-media before `focus_areas` / `member_preferences` | prose only | `verify-functions.yml` checks the deployed commit reports both register kinds; `post-media-ready.mjs live` checks what staging serves now and is the only path that prints the switch statement |
| Verify Edge Functions | `main` only | member Production from `main`, staging from `staging`, enforced twice (job condition and first step) |
| `verify-staging-target.sh` | staging ref only | also refuses by name if the expected or URL project is either Production project |
| Every existing Production workflow (6), `ci.yml` and the waitlist health checks | `main` only, own environment | unchanged, byte for byte (`git diff origin/main` is empty for all eight); their rules are asserted by the tests |
| New: `deploy-db-members-production-out-of-order.yml` (stream O, 26-OFFICIAL-ACCOUNT-RELEASE.md) | did not exist | added with its behaviour unchanged: `main` only, owner only, `members-production` environment approval, the member Production queue, never `db push`; releases only 20261225000000, by hand. Classified as a member Production workflow: refuses every staging ref and the staging project (tested). It travels with B (staging promotion, later `main`), not in the CI-only PR: see Gate 1 |
| Rollback and audit | | unchanged: the same rollback scripts, ledgers, evidence logs, run summaries, plus the release commit recorded in every staging run summary |

### The gate (`scripts/staging-release.mjs gate`)

Every staging environment job runs it right after checkout, before any step
that names a secret. It refuses, doing nothing, unless all of these hold:

1. `GITHUB_REF` is `refs/heads/staging`.
2. The rules GitHub reports in force on `staging`
   (`GET repos/{repo}/rules/branches/staging`) include a pull request
   requirement, required status checks (at least one named), a force push
   block and a deletion block.
3. The run's commit is the current tip of `staging` (an old commit, or a re-run
   after `staging` moved, is refused).
4. GitHub verified the commit's signature, the committer is `web-flow` (GitHub
   itself, merging a pull request), and its first line names the PR
   (`Merge pull request #N from ...` or `... (#N)`).
5. The workflow's `EXPECTED_PROJECT_REF` is the staging project in
   `config/supabase-projects.json` and is neither `hmrliwoychnqrbbydorg`
   (waitlist Production) nor `brfdqkondnnzsguailcc` (member Production).

It reads with the run's own token (`contents: read`), and writes the commit,
PR number, signature, project and actor to the run summary. `deploy.mjs` runs
the same checks before a staging function deploy.

Everything that already ran still runs, in the same order: plan before apply,
`confirm_project_ref`, `verify-staging-target.sh`, the membership gate, the
approved list, `test-guards.sh`, `scripts/db/test.sh`, all staging checks.
The held list is still never read for staging (staging gets all ten), and
still enforced for member Production.

## 2. Settings the founder clicks

### 2.1 Ruleset for `staging`

GitHub, repository **Settings, Rules, Rulesets, New ruleset, New branch ruleset**:

| Field | Value |
| --- | --- |
| Ruleset name | `staging release` |
| Enforcement status | **Active** |
| Bypass list | **empty** (do not add Repository admin, Maintain or any app) |
| Target branches | **Add target, Include by pattern**: `staging` |
| Restrict deletions | **on** |
| Require linear history | **on** |
| Require signed commits | **on** (see note) |
| Require a pull request before merging | **on**. Required approvals: **0** (see note). Dismiss stale pull request approvals when new commits are pushed: on. Require conversation resolution before merging: on. Allowed merge methods: **Squash** only |
| Require status checks to pass | **on**. Require branches to be up to date before merging: on. Add all six, source GitHub Actions: `App (types, unit tests, build, secret scan)`, `Public site (site-only build and browser checks)`, `Database (migrations and separation checks)`, `Integration (real local Supabase)`, `Production compatibility (frontend on member Production's schema)`, `Browser (sign-in journey on local Supabase)` |
| Block force pushes | **on** |
| Everything else | off |

Notes:

* **Approvals 0.** The repository has one person. GitHub never lets an author
  approve their own PR, and PRs from Claude's branches are opened under your
  account, so a required approval would lock `staging`. Your review is the
  merge itself (only you can merge) and the `staging` environment approval on
  every run. If a second reviewer joins, set it to 1.
* **Restrict who can push.** GitHub offers it only for organization
  repositories. Here the same result comes from the rules: with a PR required,
  no bypass, and force pushes blocked, nobody, you included, can push to
  `staging` directly; only a merged PR moves it, and only collaborators (you)
  can merge.
* **Signed commits.** Squash merges made by GitHub are signed by GitHub, so
  this costs nothing. If GitHub ever refuses a squash merge because of it,
  turning it off loses no protection: the gate refuses an unsigned tip anyway.
* **Squash only.** The tip is then always one GitHub-signed commit whose tree
  is exactly the reviewed PR head (Claude builds each promotion branch with the
  current `staging` tip as a parent, so the squash is that tree).
* `ci.yml` already runs on every `pull_request`, so PRs into `staging` get all
  six checks with no CI change.

### 2.2 The `staging` environment

**Settings, Environments, staging**:

| Field | Value |
| --- | --- |
| Required reviewers | **on**, you |
| Prevent self-review | **off** (you are the only reviewer and you start the runs) |
| Wait timer | none |
| Allow administrators to bypass configured protection rules | **off** |
| Deployment branches and tags | **Selected branches and tags**: remove `main`, add branch rule `staging`. Nothing else |
| Secrets and variables | unchanged (inventory below) |

### 2.3 Unchanged

* `production` and `members-production`: deployment branches `main` only,
  you as required reviewer. Do not edit them.
* The `main` branch protection.
* **Settings, Actions, General, Workflow permissions**: keep "Read repository
  contents and packages permissions", and "Allow GitHub Actions to create and
  approve pull requests" **off**.

## 3. Secrets and variables inventory

No secret is repository-wide or organization-wide, and no secret value is
shared between a staging and a Production environment.

| Name | Kind | Held by | Used by |
| --- | --- | --- | --- |
| `STAGING_DATABASE_URL` | secret | `staging` only | the 8 staging workflows |
| `WAITLIST_ADMIN_DATABASE_URL` (staging login) | secret | `staging` only | waitlist-admin |
| `STAGING_FOUNDER_ACCOUNT_ID` | secret | `staging` only | staging member access, review fixture (refused if also set at repository level) |
| `STAGING_FIXTURE_MEMBER_EMAIL` | secret | `staging` only | review fixture (refused if also set at repository level) |
| `SUPABASE_PROJECT_REF` = `kpudeppgokpjhvaqrprn` | variable | `staging` | target check |
| `WAITLIST_ROLLBACK_ENABLED` | variable | `staging` only, only while a rollback is authorized (refused if at repository level) | waitlist rollback |
| `PRODUCTION_DATABASE_URL` | secret | `production` only | deploy-db-production |
| `WAITLIST_ADMIN_DATABASE_URL` (Production login) | secret | `production` only | waitlist-admin-production |
| `SUPABASE_PROJECT_REF` = `hmrliwoychnqrbbydorg` | variable | `production` | target check |
| `MEMBERS_PRODUCTION_DATABASE_URL`, `MEMBERS_DB_IDENTITY_MARKER`, `MEMBERS_FOUNDER_ACCOUNT_ID` | secrets | `members-production` only | the 4 member Production workflows, the out of order release included (refused if at repository level) |
| `MEMBERS_PROJECT_REF` = `brfdqkondnnzsguailcc` | variable | `members-production` | target check |
| `WAITLIST_*`, `PRODUCTION_WAITLIST_*` health settings | variables (not secret: URLs, origins, expected states, enabled flags) | repository | the two waitlist health checks (no environment, no database) |
| Supabase access token | none in GitHub | your computer (`supabase login`) | function deploys |

`WAITLIST_ADMIN_DATABASE_URL` is the one name used in two environments, with
two different logins for two projects. A staging job can only ever receive
the staging value, because GitHub resolves it from the job's environment and
the job's environment is fixed in the workflow (asserted by
`scripts/staging-release-workflows.test.mjs`).

Function deploys stay on your computer on purpose: a Supabase access token
reaches every project of the account, Production included, so placing one in
the `staging` environment would let staging credentials reach Production.

Check once, when you apply the settings: **Settings, Secrets and variables,
Actions**, Repository secrets is empty (Organization secrets too, if shown).

## 4. Vercel

Nothing to change unless you see otherwise. `splitpost-app` already builds
`main` for app.splitpost.ca (Production environment variables) and `staging`
for the staging site (Preview variables with the staging Supabase URL and key;
docs/STAGING-ACCEPTANCE.md section 2A). This change touches no app code, no
`vercel.json`, no build script, and no Vercel setting. Confirm once, in
**Settings, Environment Variables**, that the Preview values point at
`kpudeppgokpjhvaqrprn` and the Production values at `brfdqkondnnzsguailcc`.

## 5. The founder actions (two gates)

### Gate 1: put the structure in place (about 15 minutes)

1. Open a PR from `claude/ext-staging-release-ci` into `main` ("CI only:
   staging releases from the protected staging branch"). Its diff is
   `.github/` and `scripts/` only (30 files). Wait for the six checks, merge.
   Production sees no change (section 6).

   It does **not** carry stream O's out of order release workflow. That
   procedure imports B's held guard (`scripts/db/members-held-guard.mjs`) and
   reads B's held list and round 2 migrations, none of which are on `main`;
   on `main` its own tests fail (4 of 67, plus the missing module), so `ci.yml`
   would go red, and its verify job would refuse every run anyway. It is only
   needed to release B's round 2 closure to member Production, so it arrives
   with B: on `staging` at Gate 2 (where its tests pass and every staging
   refusal test covers it) and on `main` with B's own merge after acceptance,
   before you use it.
2. Apply section 2.1 (ruleset) and section 2.2 (environment). Check section 3
   (no repository secrets).

From this moment no staging workflow can run anywhere: `main`'s copies refuse
`main`, and `staging` still holds the old copies until Gate 2. That is the
intended fail-closed state.

### Gate 2: release B to staging (about 20 minutes)

3. Open a PR from **`claude/ext-integration-3-promote`** into `staging` (it
   supersedes `claude/ext-staging-release-promote`, c62985f, which must not be
   used). Its parent is the current `staging` tip (426dd9d) and its tree is
   exactly the tip of `claude/ext-integration-3`: integrated head 08517e3
   plus the one commit that records these hashes (B, round 3 streams T, L, A
   and O, the CI changes and these documents). If `staging` moves first,
   Claude rebuilds the promotion branch on the new tip. Wait for the six checks, **Squash and merge**.
4. **Actions, Deploy database to staging, Run workflow**, branch **`staging`**,
   mode `plan`, `confirm_project_ref` `kpudeppgokpjhvaqrprn`. Approve the
   `staging` environment. Expected: the release commit in the summary, and a
   plan of exactly the thirteen held migrations 20270104000000 to
   20270114000000.
5. The same with mode `apply`. Expected: the thirteen applied, all 79 staging
   checks pass (57 before), migration list 74 on both sides, all twelve
   SP-MVP-EXT switches off (taxonomy_delegated_review included).
6. On your computer, at the new `staging` tip (`git fetch origin; git checkout <tip>`):
   * `node scripts/functions/deploy.mjs deploy --target staging --function post-media --commit <tip> --operator <label> --confirm "DEPLOY post-media TO kpudeppgokpjhvaqrprn"`
   * **Actions, Verify Edge Functions**, branch `staging`, target `staging`,
     function `post-media`, mode `deployed`, the commit and the version the
     script printed. Its last step proves the commit reports
     `focus_areas:changed` and `creator_signals:changed`.
   * The same two for `classify-posts` (stand-in provider; no key needed for
     the deploy. Its worker answers 503 until `CLASSIFY_WORKER_KEY` is set, and
     does nothing while `content_classification` is off).
7. Continue with 21-STAGING-ACCEPTANCE-PLAN.md (one switch at a time,
   post-media first).

Production stays exactly where it is throughout. Member Production later
needs its own authorization after staging acceptance, through the unchanged
`main` workflows.

## 6. Why a CI-only PR to `main`, and why it changes nothing in Production

* GitHub only lists and dispatches a `workflow_dispatch` workflow that exists
  on the default branch, and then runs the copy on the branch you pick. All
  eight staging workflows already exist on `main`, so the staging copies would
  run from `staging` either way. What `main` must also carry is the new copy,
  because `main` stays the source of truth: without it, `main`'s staging
  workflows would keep accepting runs from `main` with the staging
  environment, which section 2.2 then refuses, and any future PR from `main`
  into `staging` would revert the structure.
* The gate itself, the classify-posts paths and the post-media check live in
  `scripts/`, which `main`'s workflows and the deploy script read.
* **No Production effect.** The diff is only `.github/` and `scripts/`. Vercel
  builds app.splitpost.ca from `src/`, `public/`, `index.html` and the build
  config, none of which change. Proof: the member Production build
  (`VERCEL_ENV=production`, project `splitpost-app`, branch `main`, approved,
  `brfdqkondnnzsguailcc`) of `origin/main` 271fdf5 and of the CI-only commit
  produce the same 80 files, byte for byte: manifest sha256
  `e7b0a5650366d76b944c88d1d0c2e1b2f9b67efe34e83c2aa01c22d99352e671` for both
  ("Member app bundle check passed"). On Vercel the only difference is the
  `splitpost-commit` meta tag, which records the commit.
* Every existing Production workflow is byte-identical to `main` (empty diff), so no
  database, function or waitlist Production path changes.
* Nothing is deployed by merging it: every deploy workflow is started by hand.
* Stream O's out of order release is not in this PR (Gate 1). When it reaches
  `main` with B it is started by hand only, from `main`, by you, at a commit
  you type, after the `members-production` approval, with a backup
  confirmation and its phrase; using it is its own authorization
  (26-OFFICIAL-ACCOUNT-RELEASE.md).

## 7. Threat review against the six properties

| Property (direction section 1) | How it holds | What would break it, and what stops that |
| --- | --- | --- |
| Staging frontend and database deploy independently of Production | Vercel builds `staging` on its own; the staging database and Edge Functions are released from `staging` | A staging run from `main`: refused by every job condition, the gate, and the environment's branch rule |
| Staging credentials cannot access Production | the staging secrets are logins for `kpudeppgokpjhvaqrprn` only; the gate and `verify-staging-target.sh` refuse both Production refs by name, in the expected ref and in the URL; no Supabase token in GitHub | A Production URL pasted into a staging secret: the target check refuses it before any connection |
| Production credentials stay out of staging workflows | Production secrets live only in `production` and `members-production`, both `main` only; no staging workflow names them (asserted); repository level Production secrets are refused | Editing a staging workflow to name a Production environment: needs a PR to `main` and to `staging`, CI asserts the environment of every workflow, and the Production environment refuses `staging` |
| Staging deploys only from authorized, protected branches and verified commits | `refs/heads/staging` only; ruleset in force (read live); tip only; GitHub-signed PR merge; owner only | Direct push, force push, deletion: blocked by the ruleset, no bypass. A crafted commit: not signed by GitHub, refused. An old run re-run: not the tip, refused. Another collaborator: owner checks |
| Approval, migration, rollback and audit safeguards still work | environment approval; plan before apply; held list for member Production; checksums; checks; rollbacks; ledgers; run summaries | All asserted unchanged by the workflow tests; the staging summary now also records the PR and commit |
| Production needs explicit founder authorization after staging acceptance | Production workflows unchanged: `main` only, owner only, Production environments with you as reviewer | Merging to `main` is still your action; the held list keeps the thirteen off member Production until you release them |

Residual risks, stated plainly:

* You are the only reviewer, so the protection is against mistakes, other
  collaborators and automation, not against your own account being taken over.
  Two-factor authentication on GitHub and Supabase is the control there.
* The gate trusts GitHub's own reports (rules, signature, committer). That is
  the same trust the environments already place in GitHub.
* Staging rollbacks of the thirteen migrations are still run by hand with psql
  (`scripts/db/staging-rollback-*.sql`, check then apply with a phrase), as
  before.

## 8. Tests

* `scripts/staging-release-workflows.test.mjs`: every workflow is classified
  (8 staging, 7 Production including the out of order release, 3 neither); staging jobs run only on
  `refs/heads/staging` and only for the owner (evaluated, with negatives for
  `main`, other branches, tags, another actor, a re-run by someone else);
  Production jobs are `main` only and refuse `staging`; each job uses exactly
  its own environment and only that environment's secrets; the gate step is
  first after checkout and cannot be skipped or allowed to fail; plan comes
  before apply; deliberate breaks are caught; the gate's unit and CLI tests
  (Production refs, an unprotected or moved branch, each missing rule,
  unsigned, pushed directly, no PR named, GitHub unreadable).
* `scripts/functions-deploy.test.mjs`: staging deploys only the verified tip,
  classify-posts staging only.
* `scripts/post-media-ready.test.mjs`: the static and live post-media checks,
  an older build refused, the switch statement.
* `scripts/db/test-guards.sh`: both Production refs refused by the target check.
