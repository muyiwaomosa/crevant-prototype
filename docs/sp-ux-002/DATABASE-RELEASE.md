# SP-UX-002 integrated database release

Purpose: bring hosted staging and member Production to the database the live
frontend was built for, so the founder can test the fully integrated app.
Nothing is activated: every new switch is created off, rewards stay paused, the
unified economy stays off, advertising stays off, registration stays closed.

Prepared Dec 2, 2026. Delegated preparation; every gate below is the founder's.

## 1. Current state (verified Dec 2)

| Where | State | Evidence |
|---|---|---|
| Member Production frontend | `main` dddcfc9 (PR #193 then the PR #194 compatibility fix), live on app.splitpost.ca | Bundle check after deploy: new build served, compatibility copy present |
| Member Production database | Through **20261231600000** (M3). Held 20261223000000 to 20261227000000 not present (by design) | Apply run 46747311185 (Dec 1 21:18 UTC) applied 400000, 500000, 600000; check run 46739264262 |
| Member Production Edge Functions | avatar v4, post-media v4 | verify-functions runs 46744550950, 46743426995 |
| Hosted staging frontend | `staging` 8167c9e, same tree as `main` dddcfc9 (moved Dec 2, no force push) | |
| Hosted staging database | Through **20261231600000**, all migrations including the held ones | Apply run 46716617271 (Dec 1 18:35 UTC) |
| Compatibility | Frontend dddcfc9 checked page by page against a database in member Production's exact state: no error screens, no dead controls after #194 | Local sweep, Dec 2 |

Unknown until the check run: the value of member Production's `ads` switch
(20261212000000 created it on; no release record printed it). See gate P1.

## 1a. Verification evidence (consolidated)

| Layer | Evidence | Result |
|---|---|---|
| Approved migrations | Checksums for all five match the approved list; held migrations untouched | Pass (CI Database job on 723fe41, c6f3650, 0a5ea36, dddcfc9) |
| Database security and behaviour (local) | test.sh on empty Postgres 16, behaviour tests 470 to 490 (Home exclusions, distribution, dedup, follow lists and their switch, Discover affinity and exploration floor, pilot caps and shadow measurement, post score and its privacy, ads lifecycle and delivery limit), rollback chain 201/0, member workflow 101/0, activation 38/0 | Pass |
| Integration (local Supabase) | integration.sh 135/0; CI Integration job | Pass on every commit above |
| Browser (local Supabase) | 26 of 26 journeys incl. home-reposts, tour-boost, ads-lifecycle, points-feedback 39/0; 108 screenshot scenarios at 360 to 1440 with axe; restore drill and recovery exercise | Pass |
| Unit | vitest 1353, node 314, tsc, build | Pass |
| Frontend vs Production database | Every member page swept against a database in member Production's exact state | Pass after PR #194 |
| Hosted staging | Run 46875013657, job 143440198498 at dddcfc9: five migrations applied; checks 001 to 058 pass, including 054 to 058 | Pass |
| Main after merge | CI on 0a5ea36 and dddcfc9 | Pass |

**Is another hosted verification workflow needed? No.** The residual difference
between local and hosted staging is (a) real staging data and (b) the hosted
platform (Auth, PostgREST, Vercel build settings). (a) is covered: the
migrations applied cleanly to real data and the post-apply checks ran against
it; the functions are the same SQL the behaviour tests exercise with deliberately
varied fixtures, and member Production holds only founder test data. (b) is what
the hosted smoke test exercises. A draft rollback-only
scenario runner is preserved on `claude/staging-scenario-verify` (4cbc480,
unfinished, never run on hosted staging); it is not a gate.

## 2. The five pending migrations

All five are in the member independent list and the approved checksum list,
depend only on migrations already applied on both targets, and define or
replace nothing a held migration defines. They apply in timestamp order in one
run. None reads or writes a point value, cap or ledger except M5, which keeps
both caps **enforced** and checks the rewards pause first.

| Version | Name | Check | sha256 (start) | What it does | Replaces (from) | Switch (created off) |
|---|---|---|---|---|---|---|
| 20261231700000 | home_feed_reposts (M4) | 054 | 3bc301174c98 | Home: one card per original post, reposts by people you follow, Following and My Clique filters, never your own posts (UX-43); Followers/Following lists (UX-44) | app_member_shares_page (400000), app_features (20261217) | profile_reposts, follow_lists_public |
| 20261231800000 | pilot_caps_config (M5) | 055 | 40006750483b | Two cap settings created enforced, pause checked first, audited rule version setter, inert repost reversal flag, eight read-only founder functions | sim.award, sim.award_core, ops.set_economy_setting, app_connection_progress, app_points_schedule, app_boost_overview, app_unrepost | none (settings stay enforced) |
| 20261231900000 | discover_affinity (M6) | 058 | 25897e026763 | Discover affinity rules and member controls; For you identical to today while off | app_discover_feed (500000) | discover_affinity |
| 20261231910000 | post_connection_score (M6b) | 056 | 10e5636f6e27 | Post Connection Score computed on read; nobody sees a score while off | nothing | post_connection_scores |
| 20261231920000 | ads_lifecycle | 057 | ab289115bc9b | Campaign delivery limit, publish/pause/resume/end with a founder-only status log | ads.choose (20261212), app_founder_save_campaign, two-argument app_founder_set_campaign_status (20261209) | none; `ads` switch untouched |

What members see change after apply, with switches off: Home uses the server
feed (same rules the fallback already shows), own Followers/Following links
appear on your own profile, and the Control Center shows the delivery limit and
recorded end reasons. Nothing else is visible until a switch is turned on.

## 3. Edge Functions

**None required.** No file under `supabase/functions` or
`config/function-deployments.json` changed between e302159 (the last
Production release) and `main` dddcfc9. Member Production stays on avatar v4
and post-media v4.

## 4. Backup

* The plan gives daily backups kept 7 days and no point-in-time recovery
  (`docs/RECOVERY.md`). The workflow's apply mode refuses without
  `backup_confirmed`, and our rule (M10, SP-GAM-003 step 1a) is a daily backup
  from the last 24 hours with its time recorded.
* The backups used for Gate 2 (Dec 1 10:00:25 UTC and the founder's local dumps)
  **predate** the Dec 1 21:18 apply. They are not valid for this release.
* The scheduled backup of **Dec 2 around 10:00 UTC** postdates that apply and is
  valid for an apply made **before Dec 3 around 10:00 UTC**. If the apply slips
  past that, use the Dec 3 backup instead.
* Fresh backup needed: **no new on-demand snapshot is possible on Pro**, so
  record the newest scheduled backup time T on
  [Backups](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/backups/scheduled)
  just before the apply. Recommended, as in Gate 1: also take the two native
  pg_dump files (`docs/SP-UX-001-PRODUCTION-RELEASE.md` section 5) so a restore
  does not depend on the dashboard alone.
* Rollback: none on Production (the staging rollback scripts are staging only).
  Fix forward, or roll the frontend back; a restore is for corruption only and
  loses activity after T.

## 5. Workflows, inputs and sequence

Both workflows run from `main` and only for the repository owner. Each pauses
for the environment approval (`staging`, `members-production`).

**S1. Staging apply** (writes hosted staging only)
[Deploy database to staging](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-staging.yml)
→ Run workflow, branch `main`:
* mode: `apply`
* confirm_project_ref: `kpudeppgokpjhvaqrprn`

Approve the `staging` environment when asked. Expected: 5 migrations applied,
checks 054 to 058 pass. (Apply runs the same verification as plan first, so a
separate plan run is optional.)

**S2. Staging smoke (founder, about 10 minutes)** on
https://splitpost-app-git-staging-crevant.vercel.app, signed in as the staging
founder, at phone width if convenient. Nothing here changes a setting.

1. **Home exclusions and post-publication navigation.** Create a short text
   post. Expect the "Your post is live." toast with View post; View post opens
   your post. Back on Home, your own post is not in the feed.
2. **Distribution and dedup.** Home shows posts from people you follow, each
   original post once; a post reposted by someone you follow appears once with
   "reposted" attribution (if staging has such a repost).
3. **Followers and Following.** On your own profile, both counts are links and
   each opens a list of names. On another member's profile, the counts are not
   links (others' lists stay off).
4. **Discover.** For you shows the grid as before, no error; People and Topics
   load.
5. **Connection Points.** Save another member's post. If staging rewards are on,
   "+N CP" rises beside Save and the score counts up; if paused, the paused
   wording shows and nothing is added. Either is correct for its setting.
6. **Post Connection Score privacy.** Open Insights on your own post: no score
   is shown (switch off).
7. **Advertising lifecycle.** Control Center, Ads: create a draft campaign with
   a delivery limit, save it, then End it with a reason. Expect the limit shown,
   the end recorded with your reason, and no option to restart it. Do not
   publish.
8. **Switches.** Control Center: profile_reposts, follow_lists_public,
   discover_affinity and post_connection_scores are all off.

Any error screen or a step that does not match: stop and tell Claude.

**P1. Production check** (read only)
[Deploy database to member Production](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-members-production.yml)
→ Run workflow, branch `main`:
* mode: `check`
* expected_commit: the full SHA of `main` at that moment (today
  `dddcfc940ae24ed5ce8956e90616f9452fb0c93b`)
* confirm_project_ref: `brfdqkondnnzsguailcc`
* confirm_phrase: empty; backup_confirmed: unticked

Expected: the five migrations listed as pending, every check passes. If it
stops with "advertising is switched on although ads are not approved": in the
Control Center, switch Advertising off (recorded, reversible, it is already
serving nothing), then run P1 again. **The apply mode runs this check only
after applying, so P1 must pass before P2.**

**P2. Production apply** (writes member Production)
Same workflow, branch `main`:
* mode: `apply`
* expected_commit: the same full SHA as P1 (if `main` moved, use the new one
  and run P1 again)
* confirm_project_ref: `brfdqkondnnzsguailcc`
* confirm_phrase: `APPLY TO MEMBER PRODUCTION`
* backup_confirmed: ticked, after recording T (section 4)

G3 preparation, in order: (1) P1 has passed at this same commit; (2) open
[Backups](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/backups/scheduled)
and write down T, the newest scheduled backup, which must be after Dec 1 21:18
UTC (the last apply) and less than 24 hours old; (3) optionally take the two
native pg_dump files; (4) dispatch P2. Do not merge anything to `main` between
P1 and P2 (it changes expected_commit; if it happens, run P1 again).

Approve `members-production` when asked. Expected: plan lists exactly the five,
apply records them, nothing left pending, every check passes with
`--require-all`.

**Main freeze.** From the moment P1 is dispatched until P3 is complete, nothing
merges to `main` (no PR, no docs-only change). A merge changes the commit P2 must
match and redeploys the frontend mid-release. If one happens anyway, run P1 again
at the new commit before P2.

**P2 post-deployment verification (Claude, read from the run log):** plan lists
exactly 20261231700000, 800000, 900000, 910000, 920000; "Still not applied" is
empty; checks run with `--require-all`, 0 skipped, including 054 to 058 and the
member check 001 (ads off, external access closed, photos as approved).

**P3. Production smoke** (founder) on app.splitpost.ca, as S2. Rewards paused,
ads off, registration closed, every new switch off in the Control Center.

P3 steps on app.splitpost.ca (about 5 minutes, nothing changes a setting):
1. Own profile: Followers and Following counts are links and open lists.
2. Create a post: "Your post is live." toast, View post opens it; it is not on Home.
3. Home, Discover (For you, People, Topics), My Split and Boost load without errors;
   My Split shows the paused wording.
4. Insights on your own post: no Post Connection Score.
5. Control Center: rewards paused, Advertising off, registration closed;
   profile_reposts, follow_lists_public, discover_affinity, post_connection_scores off.
6. Control Center, Ads: the delivery limit field shows (do not publish anything).

**After P3** (Claude): update `config/member-production-schema.json`
`appliedThrough` to 20261231920000 and remove the five migrations' entries from
`config/rpc-ahead-of-production.json`, in one PR (CI only, no app change).

## 6. Minimum founder gates

| Gate | Action | Why it is yours |
|---|---|---|
| G1 | Dispatch S1 and approve the `staging` environment | Environment approval cannot be delegated (DD-08) |
| G2 | Dispatch P1 and approve `members-production`; switch ads off if it stops on ads | Production access; DD-16 |
| G3 | Record backup T, dispatch P2 with the phrase and approve | Production database apply |

S2 and P3 are your acceptance checks, not separate approvals. Nothing else is
needed for this release: no Edge Function, no switch turned on, no policy.

## 6a. Remaining release blockers

Only R2 (P1 must pass, ads switch off if it stops), R3 (backup T) and R4 (P2).
S2 and P3 are acceptance checks. No decision in HANDOVER section 4 blocks the
apply, because every feature it governs is created off. The compatibility guard
PR (section 7) is not a blocker; merge it before P1 or after P3, never between.

## 7. Release governance lessons (PR #193, #194)

See `docs/RELEASE-GOVERNANCE.md` on `claude/release-compat-guard` (in progress):
merging to `main` is a Production frontend deployment; frontend changes must
work against the database Production has now; the database goes first or the
frontend degrades; two automated checks enforce it on every pull request.
