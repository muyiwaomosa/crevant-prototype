# Release governance: frontend and member Production database

**Merging to `main` deploys the member frontend to Production
(app.splitpost.ca, Vercel project splitpost-app).** Migrations reach member
Production separately: only the member subset
(`scripts/db/members-subset.sh`, never the held migrations in
`supabase/members-held-migrations.txt`), each apply approved at the founder's
gate (`deploy-db-members-production.yml`, docs/MEMBER-PRODUCTION.md). So at any
moment `main` can be ahead of the database it talks to.

The lesson this encodes: PR #193 merged the SP-UX-002 frontend while member
Production lacked five migrations (20261231700000 to 20261231920000). Your own
profile's Followers / Following counts linked to lists that could not load,
and the Control Center campaign form offered a delivery limit the database's
function dropped. PR #194 fixed both. From now on these rules hold, and two
automated checks enforce them on every pull request.

## The rules

1. **Backward compatible frontend.** Every frontend change must work against
   the database currently deployed on member Production, including when its
   supporting migrations are not applied yet. A feature that needs a newer
   migration degrades: it hides the control, or falls back to the older
   function, on the exact "function not found" answer (`isMissingFunction` in
   `src/app/api.ts`), and has a test for that absence.
2. **Forward compatible migrations.** Every migration must keep the deployed
   frontend working: no dropping or renaming a function, column or argument the
   current `main` uses, no new required argument on a function it calls.
   Replace with a compatible version first, remove later.
3. **Order.** Preferred: database first (apply the migration on member
   Production, record it), then the frontend that uses it. Otherwise the
   frontend must degrade as in rule 1 until the apply is recorded.
4. **No link or field without its data.** A link, tab or button must never lead
   to a page that then says something isn't available; a form must never offer
   a field the database won't store.
5. **Done means accepted against a real backend.** See the definition of done
   below.
6. **Published and required policy versions move together.** A release that
   changes the version of a required member document (Terms, Privacy Notice,
   Community Standards, Rewards Rules) publishes the text and requires it
   (`ops.set_policy_requirements`) in the same sitting, the requirement minutes
   after the deploy is verified live, never on a later day. Until both match,
   members who owe an acceptance cannot continue and new sign-ups are refused.
   If the requirement can't follow at once, leave the new text out of the
   release. Confirm with the read-only `versions_match` query in
   `docs/policies/PUBLISHING.md`. (Incident of December 5, 2026:
   `docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md`, section 4.)

## Standing authorization: autonomous pull request merging

Founder authorization of December 6, 2026, applying to all approved Splitpost
work packages (SP-ACT-001 and every later approved workstream). Claude may,
without asking for each one: create branches and pull requests, implement
approved requirements, resolve defects and merge conflicts, run tests and
acceptance checks, and merge:

* documentation and test-only changes into `main`;
* approved implementation changes into `staging`;
* other changes into `main` only where the merge does not trigger an
  unauthorized Production deployment. Because merging app code to `main`
  deploys the member frontend to Production (top of this page), a merge that
  changes what `npm run build` produces for member Production needs the
  founder's Production approval first.

Before every such merge: all required CI checks pass; the change stays in
approved scope; no unresolved material defect or review finding; branch
protection and security requirements are met (never bypassed); no test or
safeguard is weakened; the repository's approved merge strategy is used
(squash); and the work package's implementation register and evidence records
are updated in the same pull request or the one before the merge.

Still reserved to the founder: unapproved Production deployments or
migrations, Production feature activation, policy publication, material
changes to economic rules, material security and privacy changes, new
expenditure, destructive or irreversible operations, and material deviations
from approved requirements. Member Production database applies stay founder-run
workflows; staging runs are covered by the next section. If GitHub permissions
or branch protection prevent an authorized merge, Claude names the exact
restriction and proposes the smallest configuration change; it never works
around a safeguard.

## Standing authorization: autonomous staging deployments

Founder authorization of December 6, 2026. Staging is an autonomous
engineering and acceptance environment. For approved work, Claude implements,
tests, merges into `staging`, deploys and verifies there without asking each
time:

* staging database `plan`, `apply` and `check` runs (`deploy-db-staging.yml`);
* staging verification checks and the staging review fixture
  (`staging-review-fixture.yml`);
* staging frontend deployments (Vercel builds the `staging` branch on every
  merge);
* routine, already approved staging configuration, through the existing
  staging workflows only.

**How it runs.** Claude starts these workflows by `workflow_dispatch` from this
session's GitHub access, which acts as the repository owner, so the workflows'
owner-only checks apply unchanged. Every safeguard still runs on every run:
`staging` must be a protected branch and the run's commit its current tip,
signed by GitHub (`scripts/staging-release.mjs`); only approved migrations
with matching checksums (`supabase/approved-migrations.sha256`); the full
migration and security suite on a throwaway database before staging is
touched; the staging project reference checked four ways, and both Production
references refused (`scripts/db/verify-staging-target.sh`); the
`STAGING_DATABASE_URL` secret only in the `staging` environment; Production
workflows only from `main`, in their own environments. CI must be green before
any merge into `staging`.

**Evidence.** Each run's summary records the commit, its pull request and the
project. Claude links the run in the pull request or acceptance record it
belongs to, with its result. Because runs Claude starts show the owner's
account as actor, that record is what tells them apart from the founder's own
runs.

**SP-007 switches on staging.** Founder authorization of December 23, 2026:
"you may enable approved SP-007 feature switches on Staging without requiring
my individual approval". Claude uses `staging-sp007-switch.yml`
(`scripts/db/staging-sp007-switch.sh`), which changes only the switches on its
reviewed list (today `visual_first`), only on staging, behind the same release
gate and target check, and records each change as Control Center does (the
switch row and an append-only `ops.feature_switch_events` row whose reason
starts "staging workflow:", changed by `staging-workflow:<actor>`). Adding a
switch to the list needs a reviewed pull request. The same workflow sets the
staging photo posting audience (`photos_audience`, members or founder; founder
decision of December 23, 2026, "Open photos on Staging") through the server's
recorded `ops.set_photo_audience`, exactly as docs/EARLY-ACCESS-ACTIVATION.md
does; it never changes `photos_enabled`, the storage cap or the egress limits.
Production switches, financial settings and economic rules remain the founder's.

**Stop conditions.** Claude stops and reports, without retrying around it,
when a run fails a safeguard, when a plan lists any migration other than the
ones expected, or when a run would need a configuration change.

**Not covered, still the founder's:** member Production deployments and
database applies, Production feature activation, policy publication, material
economic changes, the pilot membership activation on staging
(`staging-activate-member-access.yml`, which grants the founder's own
membership), destructive staging operations (`waitlist-rollback-staging.yml`,
`staging-remove-pg-net.yml`, waitlist deletions in `waitlist-admin.yml`), and
user experience acceptance on hosted staging. Claude involves the founder
only for a material decision or genuine user experience acceptance.

## Two kinds of acceptance

Founder authorization of December 6, 2026. Every release candidate passes two
separate acceptances, in this order.

**1. Technical acceptance (Claude, before the founder sees the candidate).**
Everything that can be checked by a machine is checked by Claude, on hosted
staging, with recorded evidence:

* CI green (unit, integration, browser and database jobs);
* the staging database apply, with the staging security and separation
  checks;
* the automated staging acceptance (`staging-acceptance.yml`): the database
  acceptance scripts, each one transaction that is always rolled back, and
  the hosted browser journeys on desktop and mobile, run with temporary test
  accounts that are removed at the end of the run;
* regression of the critical journeys listed under the definition of done.

A candidate goes to the founder only when technical acceptance has passed. The
release record lists each acceptance row as automated (with its run link) or
founder.

**2. Founder acceptance (the founder, one session per candidate).** Only what
needs the founder's judgment or access:

* user experience and design: how it looks and feels, wording, flow;
* product and business decisions;
* checks that need the founder's own inbox, device or account (for example
  real email delivery);
* reserved governance decisions and Production release authorization.

The founder isn't asked to repeat anything technical acceptance already
proved. Claude consolidates the founder's checks into a single session list.

## Where member Production stands: `config/member-production-schema.json`

`appliedThrough` is the newest migration member Production has applied. Its
applied set is the member subset (`members-subset.sh unheld`: every migration
except the held ones) up to and including that version. Update it **in the
same PR that records a member Production apply** (the evidence in
docs/MEMBER-PRODUCTION.md), and only then: never ahead of the real apply.

## Check 1: the static RPC guard (CI App job)

`node scripts/check-rpc-compat.mjs` reads every RPC the app calls in `src/`
(the function name, and the argument names when they are written out) and
every public function the applied set defines (following replacements, drops
and overloads), and checks each call is accepted there. Tests:
`node --test scripts/check-rpc-compat.test.mjs` (also part of `npm test`).

A call that member Production can't take must be listed in
`config/rpc-ahead-of-production.json`:

```json
"app_member_follow_list": {
  "migration": "20261231700000_home_feed_reposts.sql",
  "note": "followList returns null; ... Tests: src/app/app.test.tsx 'UX-44 before 20261231700000'; ..."
}
```

The key is the function name when member Production lacks the function, or
`name(p_a, p_b)` (argument names sorted) when it has the function but no
version taking those arguments. `migration` is the migration that adds it;
`note` names the fallback and the test that covers its absence. The guard
fails on an unlisted call, and on a stale entry: member Production now has it,
the app no longer calls it, or the migration is missing, already applied or
does not define it. After recording an apply (raising `appliedThrough`), the
guard names the entries to delete.

## Check 2: the browser compatibility sweep (CI Production compatibility job)

`scripts/e2e/production-schema-compat.sh` builds a local Supabase at exactly
the applied set (checked against the recorded migrations), opens the launch
gate as test databases do, builds the app against it and runs
`e2e/production-schema-compat.e2e.cjs`: every member page as the founder, a
member and a new member (onboarding and the tour) at 390px, every tab on them
and every in-app link they show. It fails on:

* the app's error screen, an error message, an uncaught page error or a
  console error;
* a failed request, other than "function not found" for a function the
  allowlist names (any other missing function fails);
* a link or tab whose page then says something isn't available (own-profile
  Followers / Following are checked explicitly: plain numbers, or links to
  lists that load);
* a Control Center advertiser or campaign field whose value is not in the
  stored row after saving.

Locally, beside other stacks: `COMPAT_PROJECT_ID=my-compat COMPAT_PORT_SHIFT=2000
COMPAT_APP_PORT=4186 scripts/e2e/production-schema-compat.sh` (its own project
id and ports; `COMPAT_SHOTS=<dir>` keeps a screenshot of each failing page,
`COMPAT_KEEP=1` leaves the stack running). It needs Docker, psql, the pinned
Supabase CLI and Playwright, and takes about four minutes.

## Definition of done: integrated acceptance

The lesson: on Dec 4 the hosted staging app earned no Clique loyalty points,
although every mocked test and demo mode screenshot passed. The reading
journey had never been driven against a real backend in the shape members use
(PR #203 fixed it; the founder then validated the earning journey on hosted
staging).

A change touching a **critical stakeholder journey** is done only when that
journey has **end to end acceptance evidence against a real backend**.
Critical journeys are those involving authentication, points (legacy or
loyalty), content publishing, relationships (follows, Clique), discovery,
advertising, or financial records (ledgers, balances, settlements,
reconciliation).

Real backend evidence is one of:

- a browser journey in `e2e/*.e2e.cjs` run by the CI Browser job against the
  local Supabase stack (real Auth, Postgres, RLS, Edge Functions), with no
  `page.route` fakes of Supabase and no demo mode;
- a database acceptance script run on the real schema and checked in CI (for
  example `scripts/db/staging-loyalty-acceptance-test.sh`), for rules a browser
  cannot reach (ceilings, holds, reversals, reconciliation);
- a recorded run on hosted staging (the automated staging acceptance
  workflow, a committed script run on staging, or the founder's own hosted
  test), noted in STATUS with its date and result.

What does **not** count as acceptance: demo mode (`?demo`, `?loyalty=1`
harness screenshots), `page.route` or mocked server responses, unit and
component tests. They stay useful for those layers; they never close a
critical journey on their own.

The scope conformance audit applies the same test: a delivered item that
touches a critical journey is "conforming" only when its evidence is real
backend evidence. Where evidence is missing, it is listed below as a gap with
its owner, not silently counted as done.

### Where the critical journeys stand (Dec 4 audit)

| Journey | Real backend evidence | Gap |
|---|---|---|
| Sign in, access gate, onboarding | CI Browser journeys | none |
| Publishing, Discover feed | CI Browser journeys (publish basic); `publishing-journey` not in CI | progress states and Discover ranking not in CI |
| Follows, Clique | CI Browser journeys | none |
| Clique loyalty earning | `loyalty-reading-journey` in CI; founder hosted test after PR #203; acceptance script in CI | paused and pending chips not yet driven in a browser |
| Loyalty rules (ceilings, holds, replays, switch-over, reconciliation) | `staging-loyalty-acceptance.sql` in CI; hosted run pending | founder hosted run |
| Legacy points, combined balance after handover | database tests | browser journey for paused legacy state and "+X" float |
| Advertising (Control Center campaigns) | CI Browser journeys | none |
| Financial records, reversals, member deletion | database tests and RPC checks | no browser evidence; Control Center has no loyalty reconciliation page (SQL only) |

Harness screenshots cited as acceptance in older records
(`ACCEPTANCE-CORRECTIONS.md`) are design evidence only.

## Keeping Staging in step with main's release records

`main` and `staging` both take squash merges only, so git history can never
show that a release on `main` is also on `staging`: comparing commits always
reports drift. `scripts/branch-drift.mjs` compares file contents instead
(`git diff --name-status` between the two trees) and sorts every differing
path into:

- **(a) staging-ahead**, expected: product work not released yet (`src/`,
  `e2e/`, `public/`, the build files), migrations newer than `main`'s
  `appliedThrough` with their checks, rollback tests and record entries, the
  staging acceptance suites and staging workflows, product documentation, and
  CI or tooling changes that reach `main` with the next release;
- **(b) release records**, must match `main`: the member Production schema,
  policies and approvals JSON, the held and independent migration lists,
  `supabase/members-checks.txt`, `config/rpc-ahead-of-production.json`,
  `config/function-deployments.json`, the evidence logs,
  docs/MEMBER-PRODUCTION.md and release closure records,
  `supabase/approved-migrations.sha256` for released migrations, every
  migration at or before `appliedThrough`, the Production deploy and release
  workflows, and the guard and test scripts for them;
- **(c) unexpected**: anything else, such as `vercel.json` or the Production
  targets in `config/`.

It exits 1 on any (b) or (c) path, 0 otherwise, and 2 when a ref is missing.
It needs no secrets and reads only refs already fetched. `--json` gives the
same result for tools.

The procedure, after every release merged to `main` (and whenever in doubt):

1. `git fetch origin main staging && node scripts/branch-drift.mjs`
2. If it reports (b) paths, open a pull request into `staging` titled
   **"Staging: bring main's release records back"** that takes `main`'s side
   for every (b) path (`git checkout origin/main -- <path>`, or for a record
   compared entry by entry, `main`'s entries plus the staging-ahead entries the
   report lists), keeps every (a) change, and names each (c) path with a
   decision.
3. Squash merge it once its checks pass, under the usual repository rules (no
   ruleset exception).
4. Fetch again and rerun the script: it must report zero (b) and (c) paths.

## What the checks don't cover

They check RPC names and argument names, and the pages a sweep reaches. Table
and view reads (`.from(...)`), the shape of a function's answer, Edge Function
versions deployed on member Production, and what a migration does to the
deployed frontend (rule 2) still need review. Feature switches stay as a fresh
database creates them; where member Production has one turned on (photos, for
example), the pages behind it are covered by review and the feature journeys,
not by this sweep.

## Pull request checklist line

> **Production compatibility:** works on member Production as deployed
> (`config/member-production-schema.json`), or degrades with a test; any new
> call ahead of it is in `config/rpc-ahead-of-production.json`; migrations keep
> the deployed frontend working; a recorded member Production apply updates
> `appliedThrough` and removes stale entries.
>
> **Integrated acceptance:** a change to a critical journey names its real
> backend evidence; mocks and demo mode do not count.

The pull request template (`.github/pull_request_template.md`) carries it.
