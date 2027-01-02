# Member Production database (Phase 1B-1)

The member app's Production database is its own Supabase project,
`splitpost-members-production` (organization Splitpost Production (Pro),
Canada Central, `ca-central-1`, Micro compute). It is separate from staging
(`kpudeppgokpjhvaqrprn`) and from the waitlist project
(`hmrliwoychnqrbbydorg`), and nothing in this repository can point one at
another.

**State: the project is recorded, for a founder-only launch.**
`memberProduction` in `config/supabase-projects.json` names it (and
`supabase/functions/_shared/projects.ts` is generated from it), and
`app.splitpost.ca` may reach only it. In `config/member-production.json`,
`invitationsApproved` stays `false` (nobody but the launch founder can hold
membership); `photosApproved` and `postMediaFunctionApproved` are `true` for
founder-only photo posting, which stays off in the database until the steps
in `docs/PHOTOS.md` ("Founder-only photos on member Production") pass. Its database is set up only by the member
workflows below (`check`, `plan`, `apply-foundation`, then the activation),
each approved in the `members-production` environment. It shares the
Splitpost Production (Pro) organization with the waitlist project; a separate
organization is not required, because each is its own project with its own
database, credentials and API keys.

Deferred until external access is considered (not needed for the founder
alone): the waitlist login rehearsal on the real project (below), the avatar
function deployment (`docs/FUNCTIONS-DEPLOYMENT.md`), and a full restore
drill.

Photo posting stays off until the founder-only steps in `docs/PHOTOS.md` pass. External members stay out: only the launch founder
can hold membership until external access is separately approved and
recorded, and invitations stay blocked until the privacy notice is published.

## What is in this PR

| Piece | File |
| --- | --- |
| Founder-only launch gate (migration) | `supabase/migrations/20261129000000_member_launch_gate.sql` |
| Shared, staging-safe gate check | `supabase/tests/014_member_launch_gate.sql` |
| Member Production check | `supabase/tests-members/001_member_production.sql` |
| Which shared check runs after which migration | `supabase/members-checks.txt` |
| Approvals (all false when this was added) | `config/member-production.json` |
| Database workflow (check, plan, apply-foundation, apply) | `.github/workflows/deploy-db-members-production.yml` |
| Activation workflow (rehearse, activate, verify) | `.github/workflows/members-activate-member-access.yml` |
| Target check (connects to nothing) | `scripts/db/verify-members-target.sh` |
| Identity marker: provisioning and check | `scripts/db/members-identity-provision.sql`, `scripts/db/verify-members-identity.sh` |
| Waitlist login lock | `scripts/db/members-lock-waitlist-roles.sql` |
| Migration sets | `scripts/db/members-subset.sh` |
| Activation (membership, founder grant and launch gate in one transaction) and its read-only verification | `scripts/db/members-activate-member-access.sql`, `scripts/db/members-verify-activation.sql` |
| Check runner, pending list | `scripts/db/members-run-checks.sh`, `scripts/db/members-pending-migrations.sh` |
| Staging rollback of the gate | `scripts/db/staging-rollback-member-launch-gate.sql` |
| Tests | `scripts/db/members-workflow-test.sh`, `scripts/members-workflows.test.mjs`, `scripts/db/rollback-member-launch-gate-test.sh`, `supabase/tests-local/117_member_launch_gate.sql`, violations 100 to 105, `scripts/db/test-guards.sh` |

## The launch gate (20261129000000)

A row trigger, `member_access_launch_gate`, runs **before every insert and
update on `ops.member_access`**, for every role (triggers apply to
`service_role` and `postgres` too), through every path: the grant function, a
direct write, or any future function. It is not detection; the write is
refused.

* Only the **launch founder** (`ops.member_launch_settings.founder_user_id`)
  may hold the `founder` cohort, open or closed.
* While `external_access_approved` is false, only the launch founder may be
  **given or widened** membership: a new active row, re-activation, a change
  of account or cohort, removing an expiry, or extending one.
* **Narrowing is always allowed**: revoking, pausing, shortening an expiry,
  unrelated updates. So the gate never blocks taking access away, and
  existing members are never disrupted by it.
* With no launch founder set, nobody can be given or widened membership:
  **fail closed**.

Settings and records are server only: no role can write them directly (not
even `service_role`); members and visitors can't read them. Changes go
through two functions, **executable by the database owner (`postgres`) only**,
not by any API role (`service_role`, which the Edge Functions hold, included),
each recorded in the append-only `ops.member_launch_events`:

* `ops.set_external_access(actor, approved, confirm)`: opening needs the
  phrase `APPROVE EXTERNAL MEMBER ACCESS`; closing needs none. An actor label
  is required; email addresses are refused.
* `ops.set_launch_founder(actor, user, confirm)`: needs `SET THE LAUNCH
  FOUNDER`, only while no founder is set; it never replaces one.

`ops` is not exposed through the Data API either, so neither function can be
reached with an API key over HTTP. Check 014 fails if `anon`, `authenticated`,
`service_role` or `PUBLIC` can run either one.

**The phrases are operational safeguards, not authorization boundaries.**
They stop a mistaken or half-typed call; anyone who can run the function can
type them. The authorization boundary is the database owner credential
(the `postgres` password), held by the founder only.

### Opening external access: a separate, approved operation

Nothing in this repository opens external access: no migration, no workflow,
and no script outside the local test harness (`scripts/db/test-guards.sh`
fails if one does). On member Production, opening it needs, in order:

1. the privacy notice published (external invitations stay blocked until then);
2. a **reviewed PR** setting `invitationsApproved` to `true` in
   `config/member-production.json` (until then, every member workflow fails
   if external access is open, so an unapproved opening is caught on the next
   run);
3. the founder's own explicit approval of the opening itself, recorded in the
   evidence log below (date, reason, who approved);
4. then, as the database owner, `select ops.set_external_access('<label>', true, 'APPROVE EXTERNAL MEMBER ACCESS')`
   (recorded in `ops.member_launch_events`), followed by the `check` workflow.

The exact steps for controlled early access (the Production settings, the order, a smoke test and the emergency pause) are in `docs/EARLY-ACCESS-ACTIVATION.md`.

On staging the same applies except step 2: opening it there is still a
separately approved, recorded operation, never part of a migration or deploy.
A future workflow for opening would be its own reviewed PR with its own
environment approval.

### How the migration picks the founder: zero, one or several

The migration never opens the gate (`external_access_approved` starts false
everywhere, staging included) and never takes access away.

| Active founder-cohort accounts | Result |
| --- | --- |
| Exactly one | That account becomes the launch founder (recorded: `founder_set_by_migration`). |
| Zero | No founder (recorded: `founder_not_set_by_migration`). Nobody can be given membership until `ops.set_launch_founder` is run. Existing members keep their access. |
| Two or more (ambiguous) | No founder, recorded the same way. Every existing member keeps access; widening is refused; revoking and unrelated updates work. Resolve it by revoking the extra founder-cohort accounts, then `ops.set_launch_founder`. |

`scripts/db/rollback-member-launch-gate-test.sh` runs all three cases on real
local Supabase, including expired and revoked founder records.

### Staging rollout: non-disruptive, nothing opened automatically

Applying 20261129000000 to staging (the ordinary `deploy-db-staging.yml`
apply, when separately approved) sets the founder if exactly one active
founder-cohort account exists and leaves external access **closed**. Existing
staging testers keep their access; only new grants or widenings to accounts
other than the founder are refused. If staging needs new testers after that,
opening external access on staging is a **separate, approved operation**,
recorded in `ops.member_launch_events` and in the evidence log below. Nothing
in this PR runs it against staging.

Rollback on staging: `scripts/db/staging-rollback-member-launch-gate.sql`
(modes `check` and `apply`, phrase `REMOVE THE STAGING MEMBER LAUNCH GATE`).
It **refuses while external access is closed**, because removing a closed
gate would widen access; open it first (separately approved) or fix forward.
The earlier staging rollbacks refuse while the gate is recorded.

## Database identity marker

The URL can look right and still point at the wrong database. Every member
workflow therefore checks, as its first database connection, that the
database holds the marker:

1. On your own computer: `openssl rand -hex 32`. That is the marker. Never
   paste it into chat, an issue, a PR or the SQL editor.
2. Store it only as the GitHub `members-production` environment secret
   `MEMBERS_DB_IDENTITY_MARKER`.
3. Compute its SHA-256 locally: `printf '%s' '<marker>' | sha256sum` (or
   `openssl dgst -sha256`), 64 lowercase hex characters.
4. In the **new** project's dashboard SQL editor, paste
   `scripts/db/members-identity-provision.sql`, replace
   `PASTE_THE_MARKER_SHA256_HERE` with the hash (not the marker), and run it.
   It refuses a project that already has app schemas or migrations (staging
   and the waitlist project both do), refuses the placeholder or a malformed
   hash, and refuses to replace an existing marker.

The row (`env_identity.marker`, label `splitpost-members-production`) is
single, immutable (update, delete and truncate are refused) and unreadable by
the API roles. `scripts/db/verify-members-identity.sh` requires exactly one
row, the right label and a matching hash, and fails closed on a missing
secret, schema or row, or any mismatch. The marker is masked, never printed
and never passed to `psql`; only its hash is compared.

What it proves: the database behind the URL is the one where the founder
recorded the hash. It is a guard against a wrong or mistyped connection
string, not against someone with owner access, who can read the hash and copy
it elsewhere (see the bypass table).

## Waitlist logins: CONNECTION LIMIT 0

The full migration chain creates `waitlist_writer` and `waitlist_admin`, which
member Production never uses (the waitlist is its own project).
`members-lock-waitlist-roles.sql` sets `CONNECTION LIMIT 0` on both, during
`apply-foundation`, after the identity check. NOLOGIN isn't possible: check
003 (shared, unchanged) requires both roles to have LOGIN. Neither role has a
password either, so the limit is a second, independent lock. The lock refuses,
changing nothing, if a session for either role is already open (a limit stops
only new sessions).

Tested in CI (`scripts/db/members-workflow-test.sh`, `REQUIRE_POOLER_TEST=1`)
with a control password: both roles log in before the lock, and after it are
refused with `too many connections for role`, **directly and through a
PgBouncer pooler** in session mode (a fresh pooler per attempt, so no pooled
connection is reused). Check 003 passes with the lock in place.

**Rehearsal on the real project** (before any member signs up), recorded in
the evidence log: in the SQL editor set a temporary random password on
`waitlist_writer`, try to connect as it through the session pooler
(`waitlist_writer.<ref>@<pooler host>:5432`) and directly
(`db.<ref>.supabase.co:5432`), expect `too many connections for role` on
both, then `alter role waitlist_writer password null`. The direct host is
IPv6 only unless the IPv4 add-on is enabled, so run the direct attempt from a
network with IPv6. The pooler on hosted Supabase is Supavisor, not
PgBouncer, which is why this rehearsal is required as well as the CI test.

## Approvals: `config/member-production.json`

```json
{ "photosApproved": true, "invitationsApproved": false, "postMediaFunctionApproved": true, "waitlistBridgeFunctionApproved": false }
```

Changing either needs a reviewed PR, and only **allows** a separate, recorded
change in the database; it never makes one. While a flag is false,
`supabase/tests-members/001_member_production.sql` fails, and the workflow
stops, if the database shows that feature on: photo posting on, external
member access open, or any row in `ops.invitations`. The structure tests fail
if either flag is not false, or if `memberProduction.ref` is not null, in this PR.

## Member Production check

`supabase/tests-members/001_member_production.sql`, run in a read-only
session by every member workflow:

1. exactly one immutable identity marker, unreachable by the API roles;
2. `waitlist_writer` and `waitlist_admin` at connection limit 0, waitlist
   submissions off;
3. no rows in any waitlist or creator acquisition table; no invitations
   unless approved;
4. the launch gate trigger present and enabled once membership exists
   (membership recorded without the gate fails); external access closed
   unless invitations are approved, and then nobody but the launch founder
   holding active membership (this catches membership given around the gate);
5. photo posting off unless approved;
6. no `pg_net` extension and no `net` schema.

Each part applies once its migration is recorded; until then it says so.
The shared checks in `supabase/tests` run per `supabase/members-checks.txt`;
at the end of `apply`, none may be skipped.

## Workflows

All three: started by hand, from `main`, by the repository owner only (start and
re-run), at the commit typed into `expected_commit` (must equal the run's
commit), with the typed project reference, after approval of the GitHub
`members-production` environment. A first job with no environment refuses if
any member secret is visible at repository or organization level. Full TLS
verification (`verify-full`, committed CA). One shared queue,
`deploy-database-members-production`; no member workflow names a staging or
waitlist secret, environment or script, and none of theirs names a member one
(`scripts/db/test-guards.sh`).

Environment `members-production`: secrets `MEMBERS_PRODUCTION_DATABASE_URL`
(postgres login, port 5432), `MEMBERS_DB_IDENTITY_MARKER`,
`MEMBERS_FOUNDER_ACCOUNT_ID`; variable `MEMBERS_PROJECT_REF`; a required
reviewer.

`deploy-db-members-production.yml`:

| Mode | What it does |
| --- | --- |
| `check` (default) | Read only: identity, member check, shared checks for what is applied. |
| `plan` | The same, then a dry run of what the next apply would push. |
| `apply-foundation` | New, empty project only: pushes 20261106000000 to 20261121000000, locks the waitlist logins, runs the checks. Phrase `APPLY MEMBER PRODUCTION FOUNDATION`, backup confirmed. |
| `apply` | Only after activation: pushes migrations after 20261129000000, except the held ones; every migration must then be recorded and every check must run. Refuses membership recorded without the gate. Phrase `APPLY TO MEMBER PRODUCTION`, backup confirmed. |

`release-db-members-production.yml` (the usual way to release migrations once
the project is activated): one run in place of separate `plan`, `apply` and
`check` runs. Phrase `APPLY TO MEMBER PRODUCTION` and the backup confirmation
are required when the run starts, before any approval.

| Job | What it does |
| --- | --- |
| `release-gate` | No environment: refuses member secrets outside it, another commit, no phrase or no backup. |
| `verify-empty`, `verify-members` | In parallel, on throwaway databases: the same steps as `deploy-db-members-production.yml`'s verification. Nothing connects to member Production. |
| `evidence` | Records the verification for this commit and this run (`scripts/db/members-release-evidence.sh`), as an artifact of the run. |
| `plan` | **Founder approval 1** (`members-production`). Target, identity, evidence, approved migrations, what is pending, the dry run and the read-only checks. Writes the exact migration list to the run summary. Refuses an unactivated project or nothing pending. |
| `apply` | **Founder approval 2** (a separate review). Target, identity and evidence again; refuses unless what is pending now equals the approved plan exactly; dry run, push, every migration recorded, identity again, every check (`--require-all`), then the release report with each stage's time. |

The evidence is accepted only in its own run (same run id), for the same
commit, with every migration, approval, held list, check and database script
byte for byte unchanged, and at most one day old (`EVIDENCE_MAX_AGE_SECONDS`).
Missing, expired, malformed or mismatched evidence is refused. A failed job
can be re-run alone ("Re-run failed jobs"); the verification isn't repeated
while its evidence is valid, and every check after it is. A `check` run of
`deploy-db-members-production.yml` is still what `scripts/functions/deploy.mjs`
accepts as identity evidence for an Edge Function deploy.

The two founder approvals are the `members-production` environment's
protection rules in the repository settings, not something the workflow file
can enforce. Founder decision of December 20, 2026: Required reviewers stay
disabled on `members-production` for now, so once started a release run goes
from plan to apply without pausing (as release run 50672434432 did). The
founder's explicit authorization before anyone starts a member Production run
remains required, and every technical check above still runs and refuses on
its own.

`members-activate-member-access.yml` applies 20261122000000, the founder's
grant, then 20261123000000 to 20261129000000 with **the launch gate last, in
one transaction**, recording each migration exactly as `db push` would
(`rehearse` by default, `activate` with `ACTIVATE MEMBER PRODUCTION ACCESS`,
`verify` read only). The gate migration finds exactly one active
founder-cohort account, the one just granted, and names it the launch
founder, closed. None of 20261122000000 to 20261129000000 is ever pushed by
`db push`. `scripts/db/members-subset.sh verify` fails unless the activation
applies and records exactly that set, in order, the gate last.

There is no moment with an active member and no gate: if the run is
interrupted (connection lost, timeout, any failed statement or check), the
whole transaction is rolled back and the project is left with neither.
`scripts/db/members-workflow-test.sh` proves this by terminating an
activation mid-way, after the founder grant, and by making the gate
migration itself fail; then a new activation succeeds. A state with
membership but no gate (only possible by hand) fails the member check, the
read-only verification and the deploy workflow.

## Held migrations: `supabase/members-held-migrations.txt`

Some migrations are applied to staging but must wait for member Production.
The first are 20261223000000 and 20261224000000 (BL-009, the waitlist to
member journey), held by the founder on Nov 28, 2026, then 20261225000000
(UX-004-05, the official account and official distribution), held until the
founder approves it for member Production, with 20261226000000 (sponsored
distribution to several categories) and 20261227000000 (the official
account's SP-UX-004 acceptance refinements) held with it, each held until the
founder approves it for member Production. A held migration is never pushed
to member Production.

20261230000000 (the SP-GAM-003 Connection Economy, `docs/REWARDS.md`),
20261231000000 (the Discover corrections, `docs/DISCOVERY.md`) and
20261231100000 (the qualification basis guard) were held too, and with
20261231200000 (existing members accept a later policy version in the app), and are
released together as independent migrations by the SP-GAM-003 Production
release (`docs/SP-GAM-003-RELEASE.md`). They are newer than every held one,
so nothing pushed can depend on a held migration, and
`members-subset.sh` requires an independent migration only to be newer than
the **oldest** held one. The member app works with or without them: every new
call falls back when its function doesn't exist yet.

* **Plan and apply use the same list.** Both build the migration folder with
  `members-subset.sh prepare ... all`, which leaves the held migrations out
  and names them in the log.
* **The other steps ignore them too.** The pending list
  (`members-pending-migrations.sh`) and the "every migration is recorded" step
  skip held migrations. The post-apply checks report each held migration's
  check as held, so `--require-all` still requires every other check.
* **The hold fails closed.** The file is checked on every run, and the
  workflow fails if:
  * a line is malformed or has no reason;
  * a version is listed twice;
  * a version is unknown or unapproved;
  * a version is not after the launch gate;
  * a held migration is older than one that would be pushed, which could
    depend on it;
  * a held migration is already recorded on member Production, meaning the
    hold was bypassed.
* **The existing checks are unchanged.** That includes checksum approval,
  unknown migrations, the identity marker, the founder's environment approval,
  the backup confirmation and the confirmation phrase.
* **Staging never reads the list.** It keeps receiving every approved
  migration.
* **Releasing a migration is a reviewed change.** A pull request removes its
  line. The next member Production plan then lists it as pending.

### Independent migrations: `supabase/members-independent-migrations.txt`

Held migrations must normally be the newest. One reviewed exception: a
migration newer than the held ones that doesn't depend on them can be listed
here, and member Production then receives it while the held ones stay held.
The first is 20261228000000 (the early access cohort and pilot baseline,
`docs/INTELLIGENCE.md`), needed before controlled early access opens, then
20261229000000 (member policy acceptance, `docs/policies/PUBLISHING.md`),
needed before the published policies are required, then the SP-GAM-003
release: 20261230000000, 20261231000000, 20261231100000 and 20261231200000
(`docs/SP-GAM-003-RELEASE.md`).

* **What makes a migration independent.** It creates new objects, and
  replaces only functions that no held migration defines or replaces
  (20261229000000 replaces the account creation hook). It redefines no
  function, view, table or trigger that a held migration defines or replaces,
  and uses nothing that only a held migration creates.
  `scripts/members-workflows.test.mjs` reads the files and checks this.
* **Proved on the real sequence.** `scripts/db/members-workflow-test.sh` (run
  in CI and before every member Production apply) applies exactly the folder
  `members-subset.sh prepare ... all` builds, with the held migrations left
  out, and runs every member check with `--require-all`, including the
  independent migration's own check.
* **The list fails closed.** The workflow fails if a line is malformed, a
  version is listed twice, unknown, held, or not newer than the oldest held
  one.
* **Independent migrations newer than the held ones.** 20261230000000,
  20261231000000, 20261231100000 and 20261231200000 define and use nothing that only
  20261223000000 to 20261227000000 create (`scripts/members-workflows.test.mjs`),
  so member Production receives them on top of what it has, while the held
  ones stay held.
* **Releasing a held migration afterwards** means pushing it older than a
  migration already applied (`supabase db push --include-all`). That release
  is its own reviewed change.

## Sequence (each step separately approved; none is done by this PR)

1. Provision `splitpost-members-production` (Pro org, `ca-central-1`, Micro).
   Confirm `pg_net` is not enabled.
2. Identity marker (above). Create the `members-production` environment,
   its secrets, variable and reviewer.
3. Reviewed PR setting `memberProduction.ref`.
4. `check`, then `plan`, then `apply-foundation`. The waitlist login
   rehearsal (above).
5. The founder signs up in the member app against this project (needs 1B-2),
   confirms their email; store their account id as `MEMBERS_FOUNDER_ACCOUNT_ID`.
6. Activation: `rehearse`, then `activate` (membership, the founder's
   grant and the launch gate, in one transaction). Then `check`.
7. Edge Functions (Phase 1B-2, `docs/FUNCTIONS-DEPLOYMENT.md`): deploy
   **avatar only** with `scripts/functions/deploy.mjs` at the commit of a
   successful member database `check` run (step 6), then run **Verify Edge
   Functions**, then record the deployment in `config/function-deployments.json`
   by reviewed PR. post-media needs `postMediaFunctionApproved` first (a
   separate approval). join-waitlist is never deployed here.

Acceptance criteria for the disposable-project rehearsal: the Supabase CLI
migration-history compatibility test passes (`supabase db push --dry-run`
and `supabase migration list` recognise every migration the activation
recorded); the function deployment passes A, B and C2, with C1 (source
download) recorded as `match` or, if unsupported, as a documented limitation;
the waitlist login denial is confirmed through the pooler and directly.

## Privileged bypasses

The gate, the marker and the login lock bind every ordinary path. These
privileged paths can get around them; each is listed with what detects it.

| Who or what | Can bypass | How it is limited or detected |
| --- | --- | --- |
| **Table owner** (`postgres`, which owns `ops.*` and `env_identity.*`) | `alter table ... disable trigger` or `drop trigger` on the gate or the marker; direct update of the settings (owners bypass grants); drop or replace the gate functions; edit or delete the marker row after disabling its triggers; truncate the events. | Not prevented. Detected by check 014 and the member check (trigger enabled, rules present, records append only), run by every member workflow and the staging checks. The `postgres` password is held by the founder only, and never in CI except as the environment secret. |
| **`session_replication_role = replica`** (skips ordinary triggers for a session) | The gate, the marker's immutability and the append-only log, for that session's writes. | **`postgres` can set it**: Supabase's supautils extension lets its privileged role set this parameter, although `postgres` is not a superuser (proven on local Supabase, Postgres 17, in a rolled-back transaction; assume hosted Supabase is the same). `service_role` cannot (also proven). Not preventable from SQL. Detected afterwards: while invitations are not approved, the member Production check fails if anyone but the launch founder holds active membership, and check 014 fails on a second active founder. |
| **Logical replication and restore** | A subscription applies rows with replication role `replica`, so triggers don't fire; `pg_restore --disable-triggers` likewise. | Needs replication or superuser rights (`pg_create_subscription` or superuser). No subscriptions are configured; adding one is a reviewed change. Run check 014 and the member check after any restore. |
| **Supabase superuser and platform** (`supabase_admin`, Supabase staff) | Everything. | Outside this repository's control; the provider's access controls. |
| **`service_role`** (the Edge Functions' key) | Nothing here: it can't write the settings or records, can't run `ops.set_external_access` or `ops.set_launch_founder` (even with the phrases), and can't set `session_replication_role`. It can call `ops.grant_member_access`, which the gate still binds. | Tested in `117` and on local Supabase; check 014 fails if it is ever granted either function. |
| **`CONNECTION LIMIT 0`** | Stops new sessions only. A member of the role (or a superuser) can `SET ROLE waitlist_writer` inside an existing session; the owner can raise the limit or set a password. | No one is granted those roles. The member check fails if the limit is not 0; the lock refuses if a session is open. |
| **Identity marker** | Proves the hash is present, not who put it there; anyone with owner access can read the hash and copy it into another database, or (after disabling the triggers) change it. | A guard against a wrong connection string, not an insider. The member check fails if the marker's triggers are disabled. |

## Applied: 20270131970000 (v8.3, reactions are videos)

**Status: applied on member Production** on December 27, 2026, together with 20270131980000 (photos in comments,
below), by release [run 52185436939](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52185436939) at
`5779c23` (plan [run 52183131888](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52183131888) listed
exactly 20270131970000 and 20270131980000; check
[run 52187669907](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52187669907) passed with 156
included). Recorded: `appliedThrough` 20270131980000 (evidence log below).

Founder decisions of December 27, 2026: "limit reactions to video" and "block the written reactions on the server too".
From the moment it is applied, a new reaction needs a video of the reacting member's own; written reactions, photo
reactions, a sequence of text pieces only and a comment shared as a reaction without a video are refused with
`reaction_video_required` (the app shows "Reactions are videos now. Add a comment instead."). Existing reactions are
not touched and keep displaying. No switch (the block is unconditional), no new RPC, no point, ledger, award or reward
rule change. Listed as a reviewed independent migration (never held); member check `156_v83_video_only_reactions.sql`;
behaviour in `supabase/tests-local/99999_v83_video_only_reactions.sql`.

* **What it changes.** `app_create_reaction` (20270130500000's definition) refuses unless `p_media` is a video upload
  of the caller's own, or the call comes from `app_create_sequenced_reaction` carrying a clip (a transaction-local
  mark); `app_create_sequenced_reaction` (20270128300000's definition) refuses a sequence with no clip;
  `app_create_comment_reaction` is unchanged and refused through `app_create_reaction`. Insert on `social.reactions`,
  `social.take_segments` and `social.comment_shares` is revoked from `service_role` (members never had it; no Edge
  Function uses it).
* **Order.** Release the app change that stops offering written, photo and shared-comment reactions (branch
  `v83-videoreact`) first or together; an older app still offers Write, and members then see the message above
  instead of a published reaction.
* **Staging is not part of this release** (founder decision, December 27, 2026: Production first, no Staging cycles).
  The member Production workflows run from `main` and need nothing from Staging.
* **Member Production (the founder).** Once this is merged to `main`: Actions, **Release
  database to member Production** (`release-db-members-production.yml`), Run workflow on `main` with
  `expected_commit` = the full SHA of `main` that contains 20270131970000, `confirm_project_ref` = the member
  Production project reference, `confirm_phrase` = `APPLY TO MEMBER PRODUCTION`, `backup_confirmed` ticked after
  confirming a current backup or restore point. The plan must list exactly 20270131970000 (stop if it lists anything
  else), or, once 20270131980000 (photos in comments, below) is on `main` too and not yet applied, exactly
  20270131970000 and 20270131980000 in that order; approve the plan, then the apply. Afterwards the member checks report check 156 passed. Record the run in the
  evidence log and move `appliedThrough` in `config/member-production-schema.json` to 20270131970000 in a reviewed PR.
  Done: both migrations were planned, applied and checked by the runs above, and `appliedThrough` is 20270131980000.
* **Rollback.** Forward only on member Production through the workflows. If the founder decides to undo it:
  `scripts/db/staging-rollback-v83-video-only-reactions.sql` (`mode=check`, then `mode=apply` with
  `REMOVE V8.3 VIDEO-ONLY REACTIONS 20270131970000`), run by the founder with the postgres login; it restores both
  functions exactly and the server key's insert, keeps every reaction published since, and refuses once a later
  migration is recorded. Tested by `scripts/db/rollback-v83-video-only-reactions-test.sh`.

## Pending founder step: Rewards Rules 1.6-interim and Member Privacy Notice 1.11-interim (active points)

**Status: pending.** The founder approved the wording on January 2, 2027. Both are published, effective January 2, 2027, by the PR
that adds this entry; the 1.5 and 1.10 texts are kept in `docs/policies/interim-1.0/archive`. Until step 2 runs, the app keeps
offering the versions member Production requires (`docs/policies/PUBLISHING.md`, R1.9).

**Order.** First every step of the entry below (1.10-interim and Terms 1.2-interim), then the database release of 20270207000000
(`docs/CREATOR-PATH.md`), and `app.splitpost.ca/member-privacy/1.11-interim` and `app.splitpost.ca/rewards-rules/1.6-interim` open.
Then, in the SQL Editor of member Production (`splitpost-members-production`), in one sitting. Nothing else changes.

0. Read-only, before: expect Terms 1.2-interim, privacy 1.10-interim, rewards 1.5-interim, and 1.5-interim to 1.10-interim for Champions. Stop if they differ.

   ```sql
   select public.app_required_policies(), (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

1. Add 1.11-interim to the notices that disclose Community Champions (that section is unchanged), so no one who accepts
   it drops out of Champions.

   ```sql
   select ops.set_champions_privacy_versions('founder', array['1.5-interim','1.6-interim','1.7-interim','1.8-interim','1.9-interim','1.10-interim','1.11-interim'], 'Member Privacy Notice 1.11-interim keeps the Community Champions section unchanged (published January 2, 2027)');
   ```

2. Require both (actor, Terms, Privacy, Standards, Rewards, reason). Every member is then asked to accept them before continuing.

   ```sql
   select ops.set_policy_requirements('founder', '1.2-interim', '1.11-interim', '1.0-interim', '1.6-interim', 'Rewards Rules 1.6-interim and Member Privacy Notice 1.11-interim (active points, Your path) published January 2, 2027');
   ```

3. Read-only, after: expect versions_match true and the seven versions for Champions.

   ```sql
   select ops.required_policies() as required_now,
          ops.required_policies() = '{"terms":"1.2-interim","privacy":"1.11-interim","standards":"1.0-interim","rewards":"1.6-interim"}'::jsonb as versions_match,
          (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

4. Turn on Active points in Control Center. From then on points count.

A follow-up PR records the run in the evidence log and in `config/member-production-policies.json`.

## Pending founder step: Member Privacy Notice 1.10-interim and Terms of Service 1.2-interim (shared posts)

**Status: pending.** The founder approved the wording on January 2, 2027. Both are published, effective January 2, 2027, by the PR
that adds this entry; the 1.9 and 1.1 texts are kept in `docs/policies/interim-1.0/archive`. Until step 2 runs, the app keeps
offering the versions member Production requires (`docs/policies/PUBLISHING.md`, R1.9).

**Order.** First the database release of 20270206000000, then post-media (`docs/SHARED-POSTS.md`), and
`app.splitpost.ca/member-privacy` shows "Version 1.10-interim, effective January 2, 2027". Then, in the SQL Editor of member
Production (`splitpost-members-production`), in one sitting. Community Standards, Rewards Rules and every other switch are unchanged.

0. Read-only, before: expect Terms 1.1-interim, privacy 1.9-interim, and 1.5-interim to 1.9-interim for Champions. Stop if they differ.

   ```sql
   select public.app_required_policies(), (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

1. Add 1.10-interim to the notices that disclose Community Champions (that section is unchanged), so no one who accepts
   it drops out of Champions.

   ```sql
   select ops.set_champions_privacy_versions('founder', array['1.5-interim','1.6-interim','1.7-interim','1.8-interim','1.9-interim','1.10-interim'], 'Member Privacy Notice 1.10-interim keeps the Community Champions section unchanged (published January 2, 2027)');
   ```

2. Require both (actor, Terms, Privacy, Standards, Rewards, reason). Every member is then asked to accept them before continuing.

   ```sql
   select ops.set_policy_requirements('founder', '1.2-interim', '1.10-interim', '1.0-interim', '1.5-interim', 'Member Privacy Notice 1.10-interim and Terms 1.2-interim (shared posts, pictures in notifications) published January 2, 2027');
   ```

3. Read-only, after: expect versions_match true and the six versions for Champions.

   ```sql
   select ops.required_policies() as required_now,
          ops.required_policies() = '{"terms":"1.2-interim","privacy":"1.10-interim","standards":"1.0-interim","rewards":"1.5-interim"}'::jsonb as versions_match,
          (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

4. Open shared posts to people without an account. Only posts of creators who accepted both documents open.

   ```sql
   select ops.set_public_previews('founder', true, 'Shared posts: Privacy Notice 1.10-interim and Terms 1.2-interim are required');
   ```

5. Deploy and verify push-notifications, so notifications show the post's picture.

A follow-up PR records the run in the evidence log and in `config/member-production-policies.json`.

## Pending founder step: Member Privacy Notice 1.9-interim (real businesses, Discover and videos)

**Status: pending.** The founder approved the wording on December 31, 2026 and reported pesa's permission the same day; the details go on
record in Control Center, Ad campaigns, before any of its ads can be on. The notice is published, effective December 31, 2026,
by the PR that adds this entry; the 1.8 text is kept in `archive/MEMBER-PRIVACY-NOTICE-1.8-interim.md`. Until step 2
runs, the app keeps offering 1.8-interim, as member Production requires it (`docs/policies/PUBLISHING.md`, R1.9).

**Order.** After the deploy is verified: `app.splitpost.ca/member-privacy` shows "Version 1.9-interim, effective
December 31, 2026". Then, in the SQL Editor of member Production (`splitpost-members-production`), in one sitting. This turns
no ads on: no migration, switch or economic rule changes here; Terms, Community Standards and Rewards Rules are unchanged.

0. Read-only, before: expect privacy 1.8-interim, and 1.5-interim to 1.8-interim for Champions. Stop if they differ.

   ```sql
   select public.app_required_policies(), (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

1. Add 1.9-interim to the notices that disclose Community Champions (that section is unchanged), so no one who accepts
   it drops out of Champions. The call sets the whole list; a version already listed keeps its first approval.

   ```sql
   select ops.set_champions_privacy_versions('founder', array['1.5-interim','1.6-interim','1.7-interim','1.8-interim','1.9-interim'], 'Member Privacy Notice 1.9-interim keeps the Community Champions section unchanged (published December 31, 2026)');
   ```

2. Require Member Privacy Notice 1.9-interim (actor, Terms, Privacy, Standards, Rewards, reason). Every member is then
   asked to accept it before continuing.

   ```sql
   select ops.set_policy_requirements('founder', '1.1-interim', '1.9-interim', '1.0-interim', '1.5-interim', 'Member Privacy Notice 1.9-interim (test ads for real businesses, on Discover and in videos) published December 31, 2026');
   ```

3. Read-only, after: expect privacy 1.9-interim, versions_match true, and the five versions for Champions.

   ```sql
   select ops.required_policies() as required_now,
          ops.required_policies() = '{"terms":"1.1-interim","privacy":"1.9-interim","standards":"1.0-interim","rewards":"1.5-interim"}'::jsonb as versions_match,
          (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

A follow-up PR records the run in the evidence log and in `config/member-production-policies.json`.

## Founder step done: Member Privacy Notice 1.8-interim (test ads)

**Status: done.** The founder ran steps 0 to 3 below on member Production on December 30, 2026 and reported
`versions_match` true: privacy 1.8-interim is required and the other three versions are unchanged. The live app was
answered the same required versions at 21:52 UTC. `config/member-production-policies.json` records it (evidence log
below). The text below is kept as it was written for the run.

The founder approved the wording on December 30, 2026. It is published, effective December 30, 2026,
by PR #504 (dated December 31) and PR #506 (dated December 30, for same-day activation); the 1.7 text is kept in `archive/MEMBER-PRIVACY-NOTICE-1.7-interim.md`. Until step 2
runs, the app keeps offering 1.7-interim, as member Production requires it (`docs/policies/PUBLISHING.md`, R1.9).

**Order.** After the deploy is verified: `app.splitpost.ca/member-privacy` shows "Version 1.8-interim, effective
December 30, 2026". Then, in the SQL Editor of member Production (`splitpost-members-production`), in one sitting. This turns
no ads on: no migration, switch or economic rule changes here; Terms, Community Standards and Rewards Rules are unchanged.

0. Read-only, before: expect privacy 1.7-interim, and 1.5-interim, 1.6-interim and 1.7-interim for Champions. Stop if
   they differ.

   ```sql
   select public.app_required_policies(), (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

1. Add 1.8-interim to the notices that disclose Community Champions (that section is unchanged), so no one who accepts
   it drops out of Champions. The call sets the whole list; a version already listed keeps its first approval.

   ```sql
   select ops.set_champions_privacy_versions('founder', array['1.5-interim','1.6-interim','1.7-interim','1.8-interim'], 'Member Privacy Notice 1.8-interim keeps the Community Champions section unchanged (test ads, published December 30, 2026)');
   ```

2. Require Member Privacy Notice 1.8-interim (actor, Terms, Privacy, Standards, Rewards, reason). Every member is then
   asked to accept it before continuing.

   ```sql
   select ops.set_policy_requirements('founder', '1.1-interim', '1.8-interim', '1.0-interim', '1.5-interim', 'Member Privacy Notice 1.8-interim (test ads) published December 30, 2026');
   ```

3. Read-only, after: expect privacy 1.8-interim, versions_match true, and the four versions for Champions.

   ```sql
   select ops.required_policies() as required_now,
          ops.required_policies() = '{"terms":"1.1-interim","privacy":"1.8-interim","standards":"1.0-interim","rewards":"1.5-interim"}'::jsonb as versions_match,
          (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

The run is recorded in the evidence log below and in `config/member-production-policies.json`.

## Founder step done: Member Privacy Notice 1.7-interim (phone notifications)

**Status: done.** The founder ran steps 1 and 2 below on member Production on December 30, 2026 and confirmed step 3:
privacy 1.7-interim is required, the other three versions are unchanged, and 1.5-interim, 1.6-interim and 1.7-interim
count for Community Champions. The live app was answered the same required versions that day.
`config/member-production-policies.json` records it (evidence log below). The text below is kept as it was written for
the run.

The founder approved the wording on December 29, 2026. It is published, effective December 30, 2026,
by PR #500; the 1.6 text is kept in `archive/MEMBER-PRIVACY-NOTICE-1.6-interim.md`. Until step 2
runs, the app keeps offering 1.6-interim, as member Production requires it (`docs/policies/PUBLISHING.md`, R1.9).

**Order.** After the deploy is verified: `app.splitpost.ca/member-privacy` shows "Version 1.7-interim, effective
December 30, 2026". Then, in the SQL Editor of member Production (`splitpost-members-production`), in one sitting.
Phone notifications stay off until this and the rest of docs/PUSH-NOTIFICATIONS.md are done. No migration, switch or
economic rule changes here; Terms, Community Standards and Rewards Rules are unchanged.

0. Read-only, before: expect privacy 1.6-interim, and 1.5-interim and 1.6-interim for Champions. Stop if they differ.

   ```sql
   select public.app_required_policies(), (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

1. Add 1.7-interim to the notices that disclose Community Champions (that section is unchanged), so no one who accepts
   it drops out of Champions. The call sets the whole list; a version already listed keeps its first approval.

   ```sql
   select ops.set_champions_privacy_versions('founder', array['1.5-interim','1.6-interim','1.7-interim'], 'Member Privacy Notice 1.7-interim keeps the Community Champions section unchanged (phone notifications, published December 30, 2026)');
   ```

2. Require Member Privacy Notice 1.7-interim (actor, Terms, Privacy, Standards, Rewards, reason). Every member is then
   asked to accept it before continuing.

   ```sql
   select ops.set_policy_requirements('founder', '1.1-interim', '1.7-interim', '1.0-interim', '1.5-interim', 'Member Privacy Notice 1.7-interim (phone notifications) published December 30, 2026');
   ```

3. Read-only, after: expect privacy 1.7-interim, versions_match true, and the three versions for Champions.

   ```sql
   select ops.required_policies() as required_now,
          ops.required_policies() = '{"terms":"1.1-interim","privacy":"1.7-interim","standards":"1.0-interim","rewards":"1.5-interim"}'::jsonb as versions_match,
          (select array_agg(version order by version) from ops.champions_privacy_versions) as champions;
   ```

The run is recorded in the evidence log below and in `config/member-production-policies.json`.

## Founder step done: Member Privacy Notice 1.6-interim (photos in comments)

**Status: done.** The founder ran steps 1 and 2 below on member Production and confirmed them with the read-only checks
(step 3). As reported by the founder on December 27, 2026: Member Privacy Notice 1.6-interim is required on member
Production as of 2026-12-27 23:50:52 UTC; all other policy versions are unchanged; Community Champions privacy
eligibility is confirmed for 1.5-interim and 1.6-interim. `config/member-production-policies.json` records privacy
1.6-interim (evidence log below). The text below is kept as it was written for the run.

Member Privacy Notice 1.6-interim was approved by the founder word for word on December 27,
2026 and is published by the PR that adds this entry (`docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md`; the 1.5
text in `archive/MEMBER-PRIVACY-NOTICE-1.5-interim.md`, the 1.4 text still in `archive/MEMBER-PRIVACY-NOTICE-1.4-interim.md`).
Before the run, member Production required privacy 1.4-interim. The 1.4 and 1.5 archives stay in the app
(`docs/policies/PUBLISHING.md`: an earlier text can stay after it is no longer required).

This replaces the earlier 1.5-interim requirement step, which the founder never confirmed: do not run a separate
`ops.set_policy_requirements` with privacy 1.5-interim. Members go straight from 1.4-interim to accepting 1.6-interim.

**Order.**

* **First, deploy the app with the 1.6 text.** Merging this PR does that (`main` deploys to `app.splitpost.ca`).
  Check that `app.splitpost.ca/member-privacy` shows "Version 1.6-interim, effective December 27, 2026" before step 1. Until step 1 runs, the
  deployed app keeps offering privacy 1.4-interim from its archive, as member Production requires it
  (`docs/policies/PUBLISHING.md`, R1.9).
* **The Photos in comments switch (`comment_photos`) stays off until step 1 is done** and confirmed.
* No migration, switch, function or economic rule changes here; Terms (1.1-interim), Community Standards (1.0-interim)
  and Rewards Rules (1.5-interim) are unchanged.

**In the SQL Editor of member Production (`splitpost-members-production`), the same way as before, in one sitting,
minutes after the deploy is verified live** (`docs/RELEASE-GOVERNANCE.md`, rule 6):

0. Read-only, before: the versions required now (expect privacy 1.4-interim).

   ```sql
   select public.app_required_policies();
   ```

1. Require Member Privacy Notice 1.6-interim. The arguments are actor, Terms, Privacy, Standards, Rewards, reason
   (`supabase/migrations/20261229000000_policy_acceptance.sql`); only Privacy changes.

   ```sql
   select ops.set_policy_requirements('founder', '1.1-interim', '1.6-interim', '1.0-interim', '1.5-interim', 'Member Privacy Notice 1.6-interim (photos in comments) published December 27, 2026');
   ```

2. Record the privacy versions that disclose Community Champions. The Champions section is unchanged in 1.6-interim,
   so both 1.5-interim and 1.6-interim disclose it. The call sets the whole list; a version already listed keeps its
   first approval.

   ```sql
   select ops.set_champions_privacy_versions('founder', array['1.5-interim','1.6-interim'], 'Member Privacy Notice 1.5-interim and 1.6-interim disclose Community Champions (section 5; unchanged in 1.6-interim, photos in comments, published December 27, 2026)');
   ```

3. Read-only checks to confirm:

   ```sql
   select public.app_required_policies();
   -- expect {"terms":"1.1-interim","privacy":"1.6-interim","standards":"1.0-interim","rewards":"1.5-interim"}

   select changed_at, changed_by, reason, before_versions, after_versions
     from ops.policy_requirement_events order by id desc limit 1;
   -- expect the step 1 event: privacy from 1.4-interim to 1.6-interim, the other three unchanged

   select ops.required_policies() as required_now,
          ops.required_policies() = '{"terms":"1.1-interim","privacy":"1.6-interim","standards":"1.0-interim","rewards":"1.5-interim"}'::jsonb as versions_match;
   -- expect versions_match true

   select version, approved_at, approved_by from ops.champions_privacy_versions order by version;
   select changed_at, changed_by, before_versions, after_versions
     from ops.champions_privacy_version_events order by id desc limit 1;
   -- expect 1.5-interim and 1.6-interim
   ```

Then send the results (the event times and the read-only answers). A follow-up PR records the run: the evidence log
row below, and `config/member-production-policies.json` updated to privacy 1.6-interim with the event time in
`recorded`. Only after that is `comment_photos` considered.

## Applied: 20270131980000 (v8.3 photos in comments)

20270131980000 is approved for member Production (`supabase/members-independent-migrations.txt`; its check is
`157_v83_comment_photos.sql`). **It is applied on member Production** (December 27, 2026, with 20270131970000 before
it, release [run 52185436939](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52185436939); check
[run 52187669907](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52187669907) passed with 157
included), and post-media v13 is deployed and verified there at `5779c23` (Verify Edge Functions
[run 52189699009](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52189699009)). The `comment_photos`
switch was created off. **Staging is not part of this release** (founder decision, December 27, 2026: Production
first, no Staging cycles); the member Production workflows and the deploy script run from `main` and need nothing
from Staging. The founder's steps, in order, are in `docs/design-v3/V83-COMMENT-PHOTOS.md`:

1. Apply the migration on member Production. If 20270131970000 has not been applied there yet, the
   plan lists exactly `20270131970000` and `20270131980000`, in that order, and both are applied together; if it
   has (its apply recorded, `appliedThrough` 20270131970000), the plan lists exactly `20270131980000`. Stop if it
   lists anything else. **Done:** plan run 52183131888 listed exactly the two; release run 52185436939 applied both;
   check run 52187669907 passed.
2. Deploy post-media to member Production (`docs/FUNCTIONS-DEPLOYMENT.md`). **Done:** v13 at `5779c23`, verified by
   run 52189699009 (recorded in `config/function-deployments.json` and `docs/function-evidence-log.md`).
3. Privacy notice 1.6 is already published in the app. Run the founder step above
   (`ops.set_policy_requirements` for 1.6-interim on member Production) and wait until its run is recorded.
   **Done:** required as of 2026-12-27 23:50:52 UTC, as the founder reported; recorded by this PR.
4. Turn the switch on, only after step 3 is confirmed. Not yet recorded.

Add a row to the evidence log below once each run is done.

## Evidence log

Record each step here (date, run link, commit, result). No secrets, ids or
connection strings.

| Date | Step | Run or record | Commit | Result |
| --- | --- | --- | --- | --- |
| | | | | |
| 2026-11-27 | Read-only check before PB-2 | run 46048050246 | `1fa2e7a` | Passed: identity marker, activated, launch gate on, founder only |
| 2026-11-27 | PB-2 dry run | run 46048509500 | `1fa2e7a` | Exactly the 20 migrations 20261130 to 20261219 |
| 2026-11-27 | PB-2 apply (founder authorized; restore point 10:00:34 UTC) | run 46050706596 | `1fa2e7a` | 20 applied and recorded; 35 member checks passed, 0 skipped |
| 2026-11-27 | Check after PB-2 | run 46051191624 | `1fa2e7a` | Passed |
| 2026-11-27 | post-media v3 deployed (founder) and verified | run 46051971520 | `1fa2e7a` | 455 passed, 0 failed; avatar v1 re-verified (run 46051975445, 226 passed) |
| 2026-11-27 | Video release decision dry run | run 46063637097 | `7c0411a` | Exactly 20261220000000 |
| 2026-11-27 | Video release decision apply (founder approved; daily backup 10:00:34 UTC, within the approved 24 hour objective; the migration changes no data) | run 46064254403 | `7c0411a` | Applied and recorded; member checks passed, 0 skipped; check 036 passed (cap not yet set, uploads off, playback on, 0 device test records) |
| 2026-11-27 | Video switched on (founder: 50 GB cap, New video uploads on with a reason); PROD-VID-1 fixed (`media-src` for the member project) and accepted | PR #138 | `787c465` | First video shows a preview, plays with sound, plays after a refresh |
| 2026-11-29 | Apply 20261228000000 and 20261229000000, independent of the held migrations (founder approved; backup confirmed) | run 46222249115 | `9fab3bd` | Exactly these two pushed; held 20261223000000 to 20261227000000 not pushed; member checks passed |
| 2026-11-29 | Second apply at the same commit | run 46223159781 | `9fab3bd` | "Remote database is up to date"; nothing changed |
| 2026-11-29 | Check after the apply | run 46223588554 | `9fab3bd` | Nothing pending; 044 and 045 passed (pilot start not set; policies not required); invitations approved; external access closed (founder only); 0 skipped, 5 held |
| 2026-11-29 | **Founder's written authorization of controlled early access** (opening step 3; reason: product validation with up to 25 invited members; conditions in `docs/LEGAL-GOVERNANCE.md`, section 7). Deferred with it, before the formal pilot: the waitlist login rehearsal (M5) and the staging recovery exercise with a hosted restore drill (O2) | founder message | `00ea983` | Authorized; external access still closed until the activation block runs |
| 2026-12-04 | SP-MVP-EXT-001 release: **founder's R5 statement** (RC `d4502a8`, every switch off; backup point: scheduled physical backup 10:00:24 UTC; two-factor on GitHub and Supabase). PR-A #209 had been merged at 17:53:34 UTC, before the statement; recorded as a deviation, not backdated (`docs/sp-ux-002/R5-AUTHORIZATION.md` section 8) | founder message | `9b1ab72` | Authorized |
| 2026-12-04 | Frontend: PR-A #209 merged (tree = RC `d4502a8`); founder's nine manual Production checks | PR #209 | `9b1ab72` | Passed |
| 2026-12-04 | Check before post-media | run 47394951214 | `9b1ab72` | Member checks passed, 0 skipped, 29 held test files |
| 2026-12-04 | post-media v5 deployed (founder) and verified | run 47398402856 | `9b1ab72` | 456 passed, 0 failed; source exact match |
| 2026-12-04 | Out of order 20261225000000: verify | run 47399518835 | `9b1ab72` | "can be applied out of order now"; nothing changed; 56 recorded |
| 2026-12-04 | Out of order 20261225000000: apply (backup confirmed) | run 47402825438 | `9b1ab72` | 24 objects created, 7 definitions replaced, nothing else changed; 041 ran; checks passed, 0 skipped, 28 held; founder queries: official account tables 0 (not set up), 7 guard triggers, no other held or EXT version recorded |
| 2026-12-04 | PR-B #210 merged: 20261225000000 and the fifteen SP-MVP-EXT-001 migrations released from the hold (4 stay held) | PR #210 | `20e96f5` | Merged; tree = PR-B head |
| 2026-12-04 | Plan | run 47411347054 | `20e96f5` | Not yet applied: exactly the 15 (20270104000000 to 20270116000000); 4 held |
| 2026-12-04 | Apply attempt | run 47427361115 | `20e96f5` | Cancelled: the throwaway database verification hit its 15 minute limit on a slow runner (96 checks passed, none failed); the apply job never ran; nothing changed on member Production |
| 2026-12-04 | Verify job timeout 15 to 30 minutes (CI only, no migration or test change) | PR #212 | `7d1c075` | Merged |
| 2026-12-04 | Plan | run 47437666488 | `7d1c075` | Not yet applied and Would push: exactly the 15, in order; 4 held, not pending |
| 2026-12-04 | **Apply of the 15 SP-MVP-EXT-001 migrations** (backup confirmed) | run 47441635158 | `7d1c075` | Applied 20270104000000 to 20270116000000; "Every migration is applied."; checks with `--require-all` passed, 0 skipped, 4 held; every new switch created off; unified economy off |
| 2026-12-04 | Post-apply acceptance (founder, read-only SQL on member Production) | founder message | `7d1c075` | All 12 SP-MVP-EXT-001 switches false; `sim.legacy_handover.retired_at` null (handover not recorded, legacy points as before); the 15 applied; 133 checks passed; the 4 held untouched. Accepted |
| 2026-12-05 | Wave 2 release (inactive): PR #215 merged; staging accepted by the founder (smoke test passed; Discover limitation PRB-1 accepted for the pilot) | PR #215 | `241c233` | Merged; frontend deployed with every Wave 2 switch off |
| 2026-12-05 | **Apply of 20270117000000** (creator post labels; backup confirmed) | apply #49 | `241c233` | Applied; checks passed |
| 2026-12-05 | Check after the apply | [run 47488668798](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47488668798) (#50) | `241c233` | All checks passed, 0 skipped, 4 held (20261223000000, 20261224000000, 20261226000000, 20261227000000) |
| 2026-12-05 | PR-C: `appliedThrough` 20270117000000; the three creator post label entries removed from `config/rpc-ahead-of-production.json` (only the held waitlist calls stay ahead) | this PR | | |
| 2026-12-05 | SP-UX-003 release: PR #219 merged; staging accepted by the founder (staging database deploy [run 47570021723](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47570021723) passed; the four hosted acceptance checks passed) | PR #219 | `0f695ce` | Merged; frontend, Privacy Notice 1.2-interim and Rewards Rules 1.3-interim deployed (effective December 6, 2026), verified live |
| 2026-12-05 | Plan | [run 47577594199](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47577594199) (#51) | `0f695ce` | Passed: exactly 20270118000000 and 20270118100000 to push |
| 2026-12-05 | **Apply of 20270118000000 and 20270118100000** (reading-v3, Discover eligibility; backup confirmed) | [run 47580360636](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47580360636) (#52) | `0f695ce` | Applied; checks passed |
| 2026-12-05 | Check after the apply | [run 47582510283](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47582510283) (#53) | `0f695ce` | Passed; 4 held (20261223000000, 20261224000000, 20261226000000, 20261227000000) |
| 2026-12-06 | PR-C: `appliedThrough` 20270118100000; the three Discover D7 entries removed from `config/rpc-ahead-of-production.json` (only the held waitlist calls stay ahead). Policy requirements (Privacy 1.2, Rewards 1.3) and `follow_lists_public` follow on December 6 (`docs/sp-ux-003/PRODUCTION-VERIFICATION.md` section 4, steps 4 to 6) | this PR | | |
| 2026-12-05 | **Incident:** the app published Privacy 1.2-interim and Rewards 1.3-interim while 1.1-interim and 1.2-interim were still required; members owing an acceptance were held at the policy screen and sign-ups were refused until step 4 | founder report | `0f695ce` | Resolved by step 4; no acceptance recorded on anyone's behalf; points earning never paused (`docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md`, section 4) |
| 2026-12-05 | Policy requirements (step 4): `ops.set_policy_requirements` with Terms 1.0-interim, Privacy 1.2-interim, Standards 1.0-interim, Rewards 1.3-interim | founder, SQL Editor | | Required; updated acceptance recorded in the app (`in_app`) |
| 2026-12-06 | Policy effective dates corrected to December 5, 2026 | PR #222 | `e8a76ab` | Merged; verified live |
| 2026-12-06 | `follow_lists_public` on (step 5) | founder, Control Center | | On, audited founder activation event |
| 2026-12-06 | **Final Production verification (step 6)** at 2026-12-06T01:41:53Z | founder, read-only SQL | `e8a76ab` | 75 migrations, latest 20270118100000; `reading-v3` and `loyalty-eb2-a` in force; rewards consolidated, handover preserved; earning and bonuses active; covers, reposts, view counts, goal-based Discover on; ads and paid AI classification off. **SP-UX-003 technically accepted** (`docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md`). Open: external member sign-in recovery, registration after the policy update |
| 2026-12-07 | SP-ACT-001 release: PR #255 merged by the owner at 02:01:36 UTC, before the founder's written authorization of the Production release. Recorded as a deviation, not backdated; the authorization followed the same day (consolidated authorization after the backup and the essential acceptance checks) | PR #255 | `816c45f` | Merged; frontend serves the required policy versions while `app_required_policies` is missing |
| 2026-12-07 | Founder acceptance: backup confirmed (scheduled physical backup 10:00:18 UTC); identity marker read as member Production; required versions Terms 1.0, Privacy 1.2, Rewards 1.3, Standards 1.0; registration paused, caps 103, 50, 25 unchanged | founder message | | Accepted (`docs/sp-act-001/ACCEPTANCE-PACKAGE.md`, section 12) |
| 2026-12-07 | Plan | [run 47861140167](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47861140167) | `816c45f` | Passed: Not yet applied and Would push exactly 20270119000000 to 20270124200000 (eight), in order; 4 held, not pending; identity marker check passed |
| 2026-12-07 | **Apply of the eight SP-ACT-001 migrations** (backup confirmed) | [run 47867291578](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47867291578) | `816c45f` | Applied the eight, in order; "Every migration is applied."; member checks passed, 0 skipped, 4 held (20261223000000, 20261224000000, 20261226000000, 20261227000000); 087 to 094 ran and passed |
| 2026-12-07 | Check after the apply | [run 47873289386](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47873289386) | | Read-only; result in the run |
| 2026-12-07 | PR-C: `appliedThrough` 20270124200000; the seven SP-ACT-001 entries removed from `config/rpc-ahead-of-production.json` (only the held waitlist calls stay ahead); `config/member-production-policies.json` unchanged | this PR | | |
| 2026-12-07 | Referral automation release: PR #261 merged (founder's written authorization: release immediately after the SP-ACT-001 database release and verification; automatic confirmation kept off) | PR #261 | `c7f94cc` | Merged |
| 2026-12-07 | Plan | [run 47890696375](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47890696375) | `c7f94cc` | Passed: Not yet applied and Would push exactly 20270124300000; 4 held; identity marker check passed |
| 2026-12-07 | Apply attempt | [run 47896289403](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47896289403) | `85e8ae7` | Cancelled: the throwaway verification hit its 30 minute limit (it had grown from 17 to 26 minutes since December 5); the apply job never ran; nothing changed on member Production. Limit raised in #267 |
| 2026-12-07 | Apply attempt | run 47900534959 | `85e8ae7` | Never started: held by GitHub as "not queued yet" for two hours with the concurrency group free; replaced by the next run. If it ever starts, nothing is pending and it changes nothing |
| 2026-12-07 | **Apply of 20270124300000** (referral automation; daily backup of 10:00:18 UTC confirmed by the founder; only 20270124300000 differs from the plan's set) | [run 47922490206](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47922490206) | `85e8ae7` | Applied; "Every migration is applied."; check 095 passed; member checks passed, 0 skipped, 4 held. `referral_auto_confirm` created off; the founder verifies it off at owner session step 1 |
| 2026-12-07 | Record: `appliedThrough` 20270124300000 (no allowlist entry: the release adds no function the app calls) | this PR | | |
| 2026-12-07 | Policy requirements (SP-ACT-001): `ops.set_policy_requirements` at 23:30:12 UTC with Terms 1.1-interim, Privacy 1.3-interim, Standards 1.0-interim, Rewards 1.4-interim. Not recorded at the time; confirmed afterwards | founder, SQL Editor; read-only confirmation by the founder on December 16, 2026 (`ops.required_policies()` and `ops.policy_requirement_events`) | | Required. `config/member-production-policies.json` updated to match (it had still recorded the December 5 versions) |
| 2026-12-09 | SP-ACT-001 sample media release: PR #273 merged (founder's Gate 4 authorization of Dec 8) | PR #273 | `db1ef75` | Merged |
| 2026-12-09 | Plan | [run 48299705403](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/48299705403) | `db1ef75` | Passed: Not yet applied and Would push exactly 20270125000000; 4 held; State: activated |
| 2026-12-09 | **Apply of 20270125000000** (sample media; backup confirmed by the founder; only 20270125000000 differs from the plan's set) | [run 48305821379](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/48305821379) | `db1ef75` | Applied; "Every migration is applied."; check 096 passed; member checks passed, 0 skipped, 4 held |
| 2026-12-09 | Check after the apply | [run 48312661844](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/48312661844) | `db1ef75` | Passed: nothing pending; 4 held; State: activated; 096 passed |
| 2026-12-09 | post-media v6 deployed by the founder with check run 48312661844 and verified | [run 48328038988](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/48328038988) | `db1ef75` | 456 passed, 0 failed; source exact match |
| 2026-12-09 | Record: `appliedThrough` 20270125000000 and the post-media v6 ledger entry (no allowlist change: no app call depends on the release) | PR #274 | | |
| 2026-12-10 | SP-UX-002 v1.3 Groups A and B release: PR #286 merged (founder authorization of Dec 10, exceptions E1 to E3) | PR #286 | `aae3a0a` | Merged; CI run 48682993240 all six passed |
| 2026-12-11 | Apply, first attempt | [run 48775962293](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/48775962293) | `aae3a0a` | Refused at the commit, mode and phrase check, before connecting; nothing changed |
| 2026-12-11 | **Apply of 20270126000000, 20270126100000, 20270126300000, 20270126600000** (v1.3; backup confirmed by the founder) | [run 48776429275](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/48776429275) | `aae3a0a` | Applied; checks 097 to 100 passed; member checks passed, 0 skipped, 4 held; 20270126400000 and 20270126500000 held |
| 2026-12-11 | Groups A and B activated (`docs/sp-ux-002/v1.3/production/01-production-v13-activate-ab.sql`), smoke test; pilot start 11:32 Toronto; registration opened at 103, 50, 25 | Founder | | Reported complete (`docs/sp-act-001/PILOT-LAUNCH-RECORD.md`) |
| 2026-12-11 | Record: `appliedThrough` 20270126600000; the 14 released entries removed from `config/rpc-ahead-of-production.json` (Group D's 5 and the waitlist's 3 stay) | PR #287 | | |
| 2026-12-13 | SP-PRODUCT-003 v3.1 Packages A to F release candidate: PR #304 merged (founder authorization of Dec 13) | PR #304 | `7cfab73` | Merged; seven required checks green |
| 2026-12-13 | Plan | [run 49062195144](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/49062195144) | `7cfab73` | Would push exactly the nine release migrations; seven held |
| 2026-12-13 | Apply, first attempt | [run 49065950232](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/49065950232) | `7cfab73` | Cancelled at the 45 minute limit of the throwaway database verification; the Production job was skipped; nothing changed |
| 2026-12-13 | Verification limit 45 to 90 minutes and test 720 made independent of the time of day (founder exception: no new plan, as the only difference from the plan's commit) | PR #306 | `d90f894` | Merged; seven required checks green |
| 2026-12-13 | **Apply of 20270126700000, 20270126900000, 20270127000000, 20270127100000, 20270127200000, 20270127300000, 20270127400000, 20270127500000, 20270127600000** (SP-PRODUCT-003; backup confirmed by the founder) | [run 49115501072](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/49115501072) | `d90f894` | Applied; would-push list identical to the plan's; checks 101 and 103 to 110 passed; member checks passed, 0 skipped, 5 held; 20261223000000, 20261224000000, 20261226000000, 20261227000000, 20270126400000, 20270126500000, 20270126800000 held |
| 2026-12-13 | Production baseline smoke test, every new switch off | Founder | | Accepted |
| 2026-12-13 | Record: `appliedThrough` 20270127600000; the 27 released entries removed from `config/rpc-ahead-of-production.json` (Group D's 5 and the waitlist's 3 stay) | PR #308 | | |
| 2026-12-13 | All eight SP-PRODUCT-003 switches activated in dependency order; final Production checklist; release accepted and closed (`docs/sp-product-003/RELEASE-CLOSURE.md`) | Founder | | Accepted |
| 2026-12-17 | SP-PRODUCT-004A and 004B combined release: PR #358 merged (founder Approval A of Dec 17; Staging acceptance of 9f7815df) | PR #358 | `1d3a1f9` | Merged; seven required checks green; tree identical to the approved head bcaa2517 |
| 2026-12-17 | Plan | [run 50132136446](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50132136446) | `1d3a1f9` | Passed: Not yet applied and Would push exactly the 13 release migrations, 20270127700000 to 20270128900000; 7 held |
| 2026-12-17 | **Apply of 20270127700000, 20270127800000, 20270127900000, 20270128000000, 20270128100000, 20270128200000, 20270128300000, 20270128400000, 20270128500000, 20270128600000, 20270128700000, 20270128800000, 20270128900000** (SP-PRODUCT-004A/004B; backup confirmed by the founder) | [run 50148628215](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50148628215) | `1d3a1f9` | Applied; applied list identical to the plan's; checks 111 to 123 passed; member checks passed, 0 skipped, 5 held; 20261223000000, 20261224000000, 20261226000000, 20261227000000, 20270126400000, 20270126500000, 20270126800000 held. Every new switch created off |
| 2026-12-17 | Check after the apply | [run 50160292777](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50160292777) | `1d3a1f9` | Passed: nothing pending; identity marker check passed; member checks passed, 0 skipped, 5 held |
| 2026-12-17 | post-media v9 deployed by the founder with check run 50160292777 and verified | [run 50180251688](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50180251688) | `1d3a1f9` | 456 passed, 0 failed; source exact match; version 9 as observed and posted by deploy.mjs. See the version reconciliation row in `docs/function-evidence-log.md` (the platform counted v7 and v8 for the unchanged v6 build) |
| 2026-12-18 | Policy requirements (SP-PRODUCT-004A): `ops.set_policy_requirements` at 00:01:00 UTC (event 2026-12-18 00:01:00.982243+00) with Terms 1.1-interim, Privacy 1.4-interim, Standards 1.0-interim, Rewards 1.5-interim; Privacy from 1.3 and Rewards from 1.4, Terms and Standards unchanged; effective date December 17, 2026 | founder, SQL Editor; read-only confirmation by the founder (`public.app_required_policies()` and `ops.policy_requirement_events`) | | Required. Existing members accept the new versions on the in-app policy update screen (Terms section 14). `config/member-production-policies.json` updated to match |
| 2026-12-17 | Record: `appliedThrough` 20270128900000; the 6 released entries removed from `config/rpc-ahead-of-production.json` (Group D's 5 and the waitlist's 3 stay); the post-media v9 ledger entry; the policy requirements record | this PR | | |
| 2026-12-18 | Policy record, ledger and appliedThrough merged | PR #360 | `af1aea1` | Merged; seven required checks green |
| 2026-12-18 | All eleven SP-PRODUCT-004A/004B switches activated in order under Approval B, each with its smoke test; release closed (`docs/sp-product-004/RELEASE-CLOSURE.md`) | Founder | | Reported passed |
| 2026-12-20 | SP-PRODUCT-005A Option A release: PR #375 merged (founder Approval A of Dec 20, at the reviewed head 1fd9b91c) | PR #375 | `c601706` | Merged; seven required checks green; tree identical to 1fd9b91c; Vercel Production deployment succeeded |
| 2026-12-20 | Plan, first attempt | [run 50651142307](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50651142307) | `c601706` | Stopped at the 90 minute limit of the throwaway database verification with every check passing so far; never reached member Production |
| 2026-12-20 | One release run with two approvals and a faster subset script (founder direction; the plan's timeout fix #377 closed as superseded) | PR #378 | `d0cd2aa` | Merged; seven required checks green (Production compatibility passed 151/151 on a re-run of that job alone after one transient 500 on avatar/cover-links) |
| 2026-12-20 | **Release of 20270129000000 and 20270129200000** (SP-PRODUCT-005A; backup confirmed by the founder at dispatch) | [run 50672434432](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50672434432) | `d0cd2aa` | Verification passed (members sequence 158 passed, 0 failed; empty database passed); evidence valid; plan: not yet applied exactly 20270129000000 and 20270129200000; apply: pending exactly as planned, those two pushed, every migration recorded, identity marker passed, member checks passed, 0 skipped, 17 held. 20261223000000, 20261224000000, 20261226000000, 20261227000000, 20270126400000, 20270126500000, 20270126800000, 20270129100000, 20270129300000, 20270129400000, 20270129550000, 20270129580000, 20270129600000, 20270129700000, 20270129800000, 20270130000000, 20270130100000, 20270130200000, 20270130300000 held. Every new switch created off. Plan and apply did not pause for approval (Required reviewers disabled); the founder accepted the result as the intended release outcome |
| 2026-12-20 | `reaction_identity`, `profile_reactions`, `activity_feed` and `guide_v2` activated one at a time, each with its smoke test; `live_points`, `split_journey`, `reaction_permanence`, `champions_periods`, `community_champions`, `founder_intelligence` and `feedback_recognition` left off | Founder | | Reported: all four smoke tests passed |
| 2026-12-20 | Record: `appliedThrough` 20270129200000; the 5 released entries of 20270129000000 removed from `config/rpc-ahead-of-production.json` (Group D's 5, the waitlist's 3 and every held SP-PRODUCT-005 entry stay); release closure (`docs/sp-product-005/RELEASE-CLOSURE-005A.md`) | this PR | | |
| 2026-12-24 | **Release of 20270129800000, 20270130500000, 20270130600000, 20270130700000 and 20270130900000** (SP-PRODUCT-007, PR #418) | [run 51474235758](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/51474235758) | `6b6e589` | Success. Verification evidence valid for this commit and run; pending exactly as planned, those five pushed, every migration applied, identity marker passed; member Production checks passed (0 skipped, 17 held), 134 and 139 to 142 included. 20261223000000, 20261224000000, 20261226000000, 20261227000000, 20270126400000, 20270126500000, 20270126800000, 20270129100000, 20270129300000, 20270129400000, 20270129550000, 20270129580000, 20270129600000, 20270129700000, 20270130000000, 20270130100000, 20270130200000, 20270130300000, 20270130400000 held |
| 2026-12-25 | **Release of 20270131000000, 20270131100000 and 20270131300000** (premium redesign, design_v3 and v8, PR #437; `design_v3` created off) | [run 51806574312](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/51806574312) | `242925f` | Success. Verification evidence valid; pending exactly as planned, those three pushed, every migration applied, identity marker passed; member Production checks passed (0 skipped, 19 held), 143, 144 and 146 included. Held as before plus 20270131200000 and 20270131400000 |
| 2026-12-25 | **Release of 20270131600000, 20270131700000 and 20270131800000** (v8.1: post skins and stories, Community Champions prepared with `community_champions` off, Top reactions; PR #458) | [run 51841397146](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/51841397146) | `f1c86a9` | Success. Verification evidence valid; pending exactly as planned, those three pushed, every migration applied, identity marker passed; member Production checks passed (0 skipped, 19 held), 148, 150 and 151 included; 150: board behind the approved privacy notice (approved: none) and the 18+ confirmation, 0 members shown, daily refresh scheduled 53 5 * * *. Same held list as the run before |
| 2026-12-25 | Record: `appliedThrough` 20270131800000 (the three runs above; the SP-PRODUCT-007 and v8 records had not been made); the 12 entries of the applied migrations removed from `config/rpc-ahead-of-production.json` (`app_my_videos_without_poster`; `app_member_since`, `app_insights_totals`, `app_activity_new_posts`, `app_posts_takes`; `app_post_extras`, `app_set_post_extras`; `app_champions`, `app_champions_set_show`, `app_champions_opt_in`; `app_reactions_feed`, `app_top_reactions`), every held entry kept; the allowlist before it kept in `scripts/fixtures/members-before-v81-ledger`. With it, Member Privacy Notice 1.5-interim published (not yet required: `config/member-production-policies.json` unchanged until the founder runs `ops.set_policy_requirements`) | this PR | | |
| 2026-12-27 | Member Privacy Notice 1.6-interim (photos in comments) published, approved by the founder word for word and effective December 27, 2026; the 1.5 text archived in `docs/policies/interim-1.0/archive/MEMBER-PRIVACY-NOTICE-1.5-interim.md`. Not yet required: `config/member-production-policies.json` stays at privacy 1.4-interim until the founder runs the pending step above (`ops.set_policy_requirements`, then `ops.set_champions_privacy_versions` with 1.5-interim and 1.6-interim) | this PR | | |
| 2026-12-27 | Plan (v8.3: reactions are videos and photos in comments, PRs #477 and #479) | [run 52183131888](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52183131888) | `5779c23` | Passed: identity marker verified; not yet applied and would push exactly 20270131970000 and 20270131980000; member checks passed (2 skipped: 156 and 157, their migrations not yet applied; 19 held) |
| 2026-12-27 | **Release of 20270131970000 and 20270131980000** (v8.3: reactions are videos; photos in comments with `comment_photos` created off; backup confirmed by the founder at dispatch) | [run 52185436939](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52185436939) | `5779c23` | Success. Verification evidence valid for this commit and run; plan: not yet applied exactly 20270131970000 and 20270131980000; apply: pending exactly as planned, those two pushed, every migration applied, identity marker passed; member Production checks passed (0 skipped, 19 held), 156 and 157 included. Same held list as the run before (20261223000000, 20261224000000, 20261226000000, 20261227000000, 20270126400000, 20270126500000, 20270126800000, 20270129100000, 20270129300000, 20270129400000, 20270129550000, 20270129580000, 20270129600000, 20270129700000, 20270130000000, 20270130100000, 20270130200000, 20270130300000, 20270130400000, 20270131200000, 20270131400000). No approvals are recorded on the run: the plan and apply jobs each started within seconds of the job before them. No Staging run (founder decision: Production first) |
| 2026-12-27 | Check after the apply | [run 52187669907](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52187669907) | `5779c23` | Passed: nothing pending; identity marker verified; member checks passed, 0 skipped, 19 held; 156 and 157 passed |
| 2026-12-27 | post-media v13 deployed by the founder with check run 52187669907 and verified | [run 52189699009](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52189699009) | `5779c23` | Attempt 2: 456 passed, 0 failed; version 13 as observed and posted by deploy.mjs (commit status 23:40:55 UTC). Attempt 1 failed 450 of 456 on gateway timeouts (504), nothing changed between the attempts (`docs/function-evidence-log.md`). No Staging deploy |
| 2026-12-27 | Policy requirements (photos in comments): `ops.set_policy_requirements` with Terms 1.1-interim, Privacy 1.6-interim, Standards 1.0-interim, Rewards 1.5-interim; Privacy from 1.4-interim, the other three unchanged; required as of 2026-12-27 23:50:52 UTC | founder, SQL Editor; read-only confirmation by the founder (`public.app_required_policies()` and `ops.policy_requirement_events`), as reported by the founder | | Required. Existing members accept 1.6-interim on the in-app policy update screen. `config/member-production-policies.json` updated to match |
| 2026-12-27 | Champions privacy versions: `ops.set_champions_privacy_versions` with 1.5-interim and 1.6-interim | founder, SQL Editor; read-only confirmation by the founder, as reported by the founder | | Confirmed for both versions. The founder's report gives no event time for this step |
| 2026-12-27 | Record: `appliedThrough` 20270131980000 (the plan, release and check runs above); the one entry of the applied migrations removed from `config/rpc-ahead-of-production.json` (`app_add_comment_photo`; 20270131970000 had none), every held entry kept; the allowlist before it kept in `scripts/fixtures/members-before-v83-ledger`; the post-media v13 ledger entry; the policy requirements record (privacy 1.6-interim). `comment_photos` stays off until the founder turns it on | this PR | | |
| 2026-12-30 | Plan (phone notifications, PR #498) | [run 52643922499](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52643922499) | `9fbe783` | Passed: not yet applied and would push exactly 20270131990000; member checks passed (1 skipped: 158, its migration not yet applied; 19 held) |
| 2026-12-30 | **Release of 20270131990000** (phone notifications, `push_notifications` created off) | [run 52646177091](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52646177091) | `9fbe783` | Success: exactly 20270131990000 applied; member Production checks passed (0 skipped, 19 held), 158 included (switch off). Same held list as the run before |
| 2026-12-30 | Check after the apply | [run 52648820293](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52648820293) | `4497a1c` | Passed: identity marker verified; member checks passed, 0 skipped, 19 held; 158 passed (switch off) |
| 2026-12-30 | push-notifications v1 deployed by the founder with check run 52648820293 (PR #499 approved the function) and verified | [run 52652411727](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52652411727) | `4497a1c` | 58 passed, 0 failed; version 1 as observed and posted by deploy.mjs (commit status 01:10:52 UTC). No Staging deploy |
| 2026-12-30 | The notifications schedule: job `push-notifications`, every minute (`scripts/db/schedule-push-notifications.sql`, apply mode, as a SQL Editor copy), and one worker call with the Vault key | founder, SQL Editor; as reported by the founder | | Timer active, every safeguard true, notifications off; the worker answered 200 with state off, so the Vault key and the function secret match and nothing was sent |
| 2026-12-30 | Policy requirements (phone notifications): `ops.set_policy_requirements` with Terms 1.1-interim, Privacy 1.7-interim, Standards 1.0-interim, Rewards 1.5-interim; Privacy from 1.6-interim, the other three unchanged. Notice published by PR #500 first | founder, SQL Editor; read-only confirmation by the founder, and `public.app_required_policies()` as answered to the live app | | Required. Existing members accept 1.7-interim on the in-app policy update screen. The founder's report gives no event time |
| 2026-12-30 | Champions privacy versions: `ops.set_champions_privacy_versions` with 1.5-interim, 1.6-interim and 1.7-interim | founder, SQL Editor; read-only confirmation by the founder, as reported by the founder | | Confirmed for all three versions. The founder's report gives no event time for this step |
| 2026-12-30 | `push_notifications` turned on, and delivery to a real phone | founder, Control Center and their own phone; as reported by the founder | | A real notification arrived. The report does not name the kind of phone, so delivery is not yet recorded for both iPhone and Android |
| 2026-12-30 | Record: `appliedThrough` 20270131990000 (the plan, release and check runs above); the four entries of the applied migration removed from `config/rpc-ahead-of-production.json` (`app_push_state`, `app_push_save`, `app_push_device_add`, `app_push_device_remove`), every held entry kept; the allowlist before it kept in `scripts/fixtures/members-before-push-ledger`; the push-notifications v1 ledger entry; the policy requirements record (privacy 1.7-interim) | this PR | | |
| 2026-12-30 | Release of 20270201000000, first try | [run 52820374306](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52820374306) | `774482e` | Stopped at the gate, before any connection: the backup box was not ticked. Nothing changed |
| 2026-12-30 | **Release of 20270201000000** (test ads, PR #503, `ad_test` created off) | [run 52820649435](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52820649435) | `774482e` | Success. Plan: not yet applied and would push exactly 20270201000000; member checks passed (1 skipped: 159, its migration not yet applied; 19 held). Apply: exactly 20270201000000 applied; member Production checks passed (0 skipped, 19 held), 159 included (switch off) |
| 2026-12-30 | Champions privacy versions: `ops.set_champions_privacy_versions` with 1.5-interim, 1.6-interim, 1.7-interim and 1.8-interim | founder, SQL Editor; as reported by the founder | | Run. The founder's report gives no event time for this step |
| 2026-12-30 | Policy requirements (test ads): `ops.set_policy_requirements` with Terms 1.1-interim, Privacy 1.8-interim, Standards 1.0-interim, Rewards 1.5-interim; Privacy from 1.7-interim, the other three unchanged. Notice published by PR #504 and dated December 30 by PR #506 first | founder, SQL Editor; read-only confirmation by the founder (`versions_match` true), and `public.app_required_policies()` as answered to the live app (1.7-interim at 21:47 UTC, 1.8-interim at 21:52 UTC) | | Required. Existing members accept 1.8-interim on the in-app policy update screen |
| 2026-12-30 | Record: `appliedThrough` 20270201000000 (the release run above); the six entries of the applied migration removed from `config/rpc-ahead-of-production.json` (`app_ad_test`, `app_ad_test_mark`, `app_ad_test_shown`, `app_ad_test_visit`, `app_founder_ad_test`, `app_founder_ad_test_save`), every held entry kept; the allowlist before it kept in `scripts/fixtures/members-before-ad-test-ledger`; the policy requirements record (privacy 1.8-interim). `ad_test` is the founder's to turn on in Control Center; its state is not recorded here | this PR | | |
| 2026-12-31 | **Release of 20270202000000** (video measurement and the Monetization Lab, PR #509, `video_measurement` created off) | [run 52982828460](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52982828460) | `a686654` | Success. Plan: not yet applied and would push exactly 20270202000000; member checks passed (1 skipped: 160, its migration not yet applied; 19 held). Apply: exactly 20270202000000 applied; member Production checks passed (0 skipped, 19 held), 160 included |
| 2026-12-31 | **Release of 20270203000000** (20 minute video pilot, PR #510, `long_videos` created off) | [run 52990471919](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52990471919) | `7b2fc5a` | Success. Plan: not yet applied and would push exactly 20270203000000; member checks passed (1 skipped: 161, its migration not yet applied; 19 held). Apply: exactly 20270203000000 applied; member Production checks passed (0 skipped, 19 held), 161 included |
| 2026-12-31 | Check after the apply | [run 52992466704](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52992466704) | `7b2fc5a` | Passed: nothing pending; member checks passed, 0 skipped, 19 held |
| 2026-12-31 | post-media v15 deployed by the founder with check run 52992466704 and verified | [run 52996452317](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/52996452317) | `7b2fc5a` | 456 passed, 0 failed; version 15 as observed and posted by deploy.mjs. No Staging deploy |
| 2026-12-31 | **Release of 20270204000000 and 20270205000000** (test advertisers and campaigns, PR #512, no new switch and every ad for a real business created off; test ads in videos, PR #515, `ad_test_video` created off) | [run 53018031860](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/53018031860) | `025ac8d` | Success. Plan: not yet applied and would push exactly 20270204000000 and 20270205000000; member checks passed (2 skipped: 162 and 163, their migrations not yet applied; 19 held). Apply: exactly 20270204000000 and 20270205000000 applied; member Production checks passed (0 skipped, 19 held), 162 and 163 included |
| 2026-12-31 | Check after the apply | [run 53020218861](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/53020218861) | `025ac8d` | Passed: nothing pending; member checks passed, 0 skipped, 19 held |
| 2026-12-31 | post-media v16 deployed by the founder with check run 53020218861; **not verified** | [run 53022912378](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/53022912378) | `025ac8d` | Failed twice, 455 of 456 each time: one cleanup POST without a session got 504 instead of 401. Not in the ledger (`docs/function-evidence-log.md`). Replaced by v17 |
| 2026-12-31 | Check after the apply | [run 53030427488](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/53030427488) | `88e9ef9` | Passed: nothing pending; member checks passed, 0 skipped, 19 held |
| 2026-12-31 | post-media v17 (the unread request body fix, PR #517) deployed by the founder with check run 53030427488 and verified | [run 53033337389](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/53033337389) | `88e9ef9` | Attempts 1, 2 and 3: 456 passed, 0 failed each; version 17 as observed and posted by deploy.mjs. No Staging deploy |
| 2026-12-31 | Record: `appliedThrough` 20270205000000 (the three release runs above); the 15 entries of the applied migrations removed from `config/rpc-ahead-of-production.json`, every held entry kept; the allowlist before it kept in `scripts/fixtures/members-before-video-ledger`; the post-media v15 and v17 ledger entries. No policy requirement changed: privacy stays 1.8-interim, and Privacy Notice 1.9 is not published. The switches are the founder's; their state is not recorded here | this PR |  |  |
