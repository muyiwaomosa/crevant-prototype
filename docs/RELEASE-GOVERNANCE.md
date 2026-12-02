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

The pull request template (`.github/pull_request_template.md`) carries it.
