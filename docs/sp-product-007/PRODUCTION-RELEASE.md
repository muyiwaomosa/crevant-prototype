# SP-PRODUCT-007 Porcelain and visual first: Production release candidate

Status: **candidate, not approved.** Nothing here has been merged into `main`,
deployed, applied to member Production or switched on there. Every Production
step below is the founder's, after the founder's separate explicit approval.

Prepared under docs/RELEASE-GOVERNANCE.md and docs/MEMBER-PRODUCTION.md,
following the earlier candidates (muyiwaomosa/crevant-prototype#382 for
SP-PRODUCT-006A, and SP-PRODUCT-003's): a branch cut from `main`, carrying the
Staging work unchanged, as a draft pull request into `main`
(muyiwaomosa/crevant-prototype#418).

**Snapshot:** the `staging` tree at e0281c5b (#425, after #424) on top of
`main` at b2fab570, minus the staging-only switch workflow (#407). Anything
merged into `staging` after e0281c5b (for example the My Interests fix, #426)
is not in this candidate.

Companion records: docs/sp-product-007/PRODUCTION-VISUAL-FIRST.md (why the
existing migrations can be released without the SP-005 ones, the founder's
answers) and docs/sp-product-007/PRODUCTION-POSTER-BACKFILL.md (the poster
backfill's safeguards and exact commands).

## 1. What the release is

Three parts, each started separately by the founder:

1. **Frontend.** Merging into `main` deploys the Porcelain member app (with
   Cobalt) to app.splitpost.ca. `design_v2` is already on, so Porcelain replaces
   Signature for every member on merge. The composer's photo or video rule
   follows `visual_first` (#419): with the switch off or absent, publishing is
   exactly as today, text posts included. The app works against member
   Production as it is now (`scripts/check-rpc-compat.mjs` clean; every newer
   call allowlisted with its fallback).
2. **Database.** Five migrations leave the hold (#421) and reach member
   Production through `release-db-members-production.yml`. `visual_first` and
   `sequenced_mentions` are created **off**. Nothing economic, no leaderboard and
   no policy change is released.
3. **Video posters and visual first.** A post-media deploy, a founder-authorised
   one-off poster backfill for existing Production videos with a temporary key
   revoked straight after, then `visual_first` on in Control Center.

Founder decisions recorded (Dec 23, 2026): visual first confirmed for member
Production; the 565 historical text-only posts hidden from public surfaces,
kept in the database and visible to their authors; new standalone text posts
disabled once the switch is on; captions, written reactions and comments kept;
sequenced mentions accepted with its switch off; the unused Staging switch
workflow excluded; Production photo posting confirmed open to members
(read-only SQL: `photos_enabled = true`, `photos_audience = members`, cap set).

## 2. Inventory

### Product changes (all squash merged into `staging`, CI green)

| PR | What members see |
|---|---|
| #387 | Porcelain foundation: palette, fonts, badge header, thin points bar |
| #389 | Home: portrait Clique strip, Home re-tap, text post tiers, feed placement |
| #391 | Discover tabs, one profile layout, nonfinancial Support |
| #392 | My Split snapshot and one Activity destination |
| #394 | Conversations v2 client (reads new fields only where present; migration stays held) |
| #395, #398 | Porcelain Create: full-screen capture and preview |
| #399 | Floating reaction identity |
| #400, #412 | Header Option A (Activity, Insights, Settings), Fine Frame Clique, Manage Clique, Activity restored |
| #401 | Video thumbnails: branded placeholder, length on tiles, poster retry |
| #402 | Create: Quick Picks sheet (Library, Photo, Video) |
| #403 | Separate original and reaction video limits. Inert on Production: originals keep 300 s (extended video #406 is not in this release) |
| #404, #419 | Visual first composer, following the switch |
| #405, #411 | Poster backfill (owner list; runner) |
| #410, #415 | One feed frame for photos and videos; videos fill the frame, whole in full screen |
| #414 | Clique strip performance (stored visual first flag) |
| #420 | Cobalt: brand blue header, larger points, Fine Frame refinements |
| #424 | Release train: B1 (the photo or video rule follows `visual_first`), Cobalt, #421's member Production hold lists for visual first, hosted MW and SP-ACT-001 rows |
| #425 | Founder-authorised Production poster backfill: post-media route closed by default, `members-poster-backfill.yml` (count, run, closed-check) |

Tests and tooling that travel with them: #393, #396, #408, #409, #413, #416,
#417, and the guard tests `scripts/branch-drift.mjs` lists as class (b).

### Migrations reaching member Production (exactly five)

Member Production is applied through 20270129200000. With #421's lists, the
release pushes exactly these, in this order, and nothing else:

| Version | What | Rollback |
|---|---|---|
| 20270129800000 sp005_sequenced_mentions | sequenced reaction mentions, switch `sequenced_mentions` created off (mentions behave as today while off); newest `app_features` before visual first | forward only on member Production; Staging script in the migration's PR |
| 20270130500000 sp007_visual_first | `visual_first` created off; `social.post_listable`; every listing filters text-only posts only while on | turn the switch off (seconds, restores every list); scripts/db/staging-rollback-sp007-visual-first.sql for Staging |
| 20270130600000 sp007_video_poster_backfill | owner adds a missing poster once; `app_my_videos_without_poster` | scripts/db/staging-rollback-sp007-video-poster-backfill.sql |
| 20270130700000 sp007_video_poster_runner | `svc_videos_without_poster` (service role only, read only) | scripts/db/staging-rollback-sp007-video-poster-runner.sql |
| 20270130900000 sp007_clique_fast | stored, indexed visual first flag for the Clique strip | its rollback script (#414) |

Still held: 20270130400000 (conversations v2) and every SP-005 economic,
leaderboard, permanence, dashboard and waitlist migration, PTS-2 and Group D.
Excluded: 20270130800000 extended video (#406, not merged).

Member Production's database is forward only: the release workflow has no
rollback job. Undoing visual first is the switch, not a down migration.

### Switches and settings on member Production

| Setting | Today | After this release |
|---|---|---|
| design_v2 | on | unchanged |
| composer_v2, live_camera | to confirm (section 5) | unchanged; Porcelain Create needs both on |
| visual_first | absent | created off; founder turns it on at step 12 |
| sequenced_mentions | absent | created off; stays off |
| video_posts, video_playback | on | unchanged |
| photos_enabled / photos_audience | true / members (founder read-only SQL) | unchanged |
| Economics, live_points, ads, all SP-005 and SP-006 switches | off | unchanged |

### Edge Functions

**A post-media deploy to member Production is required** (founder-run, step 5).
Today it is v9 at 1d3a1f9b. The new version adds the poster-backfill route,
which stays closed (404) on member Production unless the founder's temporary
function secret `PRODUCTION_POSTER_BACKFILL_KEY` is set, and then also needs the
phrase and key header on every call (#425). Everything else it does is
unchanged; new uploads keep getting posters through the existing video-poster
action. avatar: unchanged.

## 3. Kept out, and how

| Item | How |
|---|---|
| Extended video (#406, 20270130800000) | not merged into `staging`, so not in the branch |
| `staging-sp007-switch.yml`, its script and test (#407) | removed from this branch (founder decision); stays on `staging` only |
| SP-005 economics, engine, Champions, permanence, waitlist waves, dashboards | migrations stay held; frontend already on `main` behind switches that stay off |
| Conversations v2 database (20270130400000) | stays held; the client degrades |
| Advertising | `adsApproved` false, unchanged |

## 4. The database release: what starting it does

**Required reviewers are disabled on the `members-production` environment
(founder decision). The workflow will not pause between its plan and apply
jobs. Starting it may authorise the whole run, apply included.** Review the
list and safeguards below before starting it. Nothing in this document claims
an approval pause.

To see exactly what would be pushed without changing anything, first run
`deploy-db-members-production.yml` in mode **plan** on `main` (dry run; it
lists the pending migrations and changes nothing). It must list exactly the
five versions in section 2. If it lists anything else, stop.

`release-db-members-production.yml` (Actions, run on `main`):

* Inputs: `expected_commit` (the full `main` SHA you reviewed), `confirm_project_ref`
  `brfdqkondnnzsguailcc`, `confirm_phrase` `APPLY TO MEMBER PRODUCTION`,
  `backup_confirmed` ticked only once a current backup or restore point of the
  member Production project exists (Supabase dashboard, Database, Backups).
* **release-gate** (no secrets): refuses a member secret outside its
  environment, another commit, a wrong phrase or reference, or no backup.
* **verify-empty** and **verify-members**: only approved migrations with
  matching checksums (`supabase/approved-migrations.sha256`); the approved
  member sets (`members-subset.sh verify`, held guard R1 to R4); every migration
  and security check on an empty database; the exact member Production sequence
  end to end on throwaway databases with `--require-all`.
* **evidence**: records that verification for this commit and run.
* **plan** (member Production, read only): target and identity marker checks;
  evidence current and unchanged; what is applied and what would be pushed;
  `supabase db push --dry-run`; every member check on what is applied.
* **apply**: target and identity again; refuses unless what is pending now
  equals the plan exactly; dry run again; `supabase db push`; every migration
  recorded; identity again; every member and shared check `--require-all`;
  release report.
* **It stops itself** on any failed step: every later job needs the earlier
  ones, nothing is pushed unless verification, evidence and plan all passed,
  and a mismatch between plan and pending refuses the apply. A check failing
  after apply fails the run: escalate, do not re-run around it.

After a successful apply, the ledger PR at step 14 records it
(`config/member-production-schema.json` `appliedThrough`, the evidence log).

## 5. Read-only Production check (founder, SQL Editor, brfdqkondnnzsguailcc)

Photo settings are already confirmed. This also gives the switch states and
the number of videos needing posters (the backfill's expected count):

```sql
begin transaction read only;
select feature, enabled from ops.feature_switches
 where feature in ('design_v2','composer_v2','live_camera','video_posts','video_playback','visual_first','sequenced_mentions')
 order by feature;
select count(*) filter (where p.media_kind is null) as text_only_live_posts,
       count(*) as live_posts
  from social.posts p where p.deleted_at is null and p.hidden_at is null;
rollback;
```

The exact number of videos without a poster comes from the backfill
workflow's `count` mode (step 7); PRODUCTION-POSTER-BACKFILL.md also has a
read-only SQL count.

## 6. Founder steps, in order

The order follows the real dependencies: the release and backfill workflows
run only from `main`, so #418 merges first; the poster route needs the poster
migrations on member Production; the post-media deploy needs a member database
check at the deployed commit; posters come before `visual_first` so Discover
has no placeholders. Each step needs the founder's separate approval. Exact
commands for steps 6 to 11: docs/sp-product-007/PRODUCTION-POSTER-BACKFILL.md.

1. **Approve and squash merge #418** into `main`, after the device review on
   Staging (Home, Discover, Create, Activity, Profile at 320, 360, 390, 430 px,
   light and dark). Vercel deploys app.splitpost.ca; publishing is unchanged
   (visual first absent). Smoke check part 1 (section 7).
2. **Database dry run and backup.** `deploy-db-members-production.yml`, mode
   plan, on `main`: it must list exactly the five migrations in section 2.
   Confirm a current backup or restore point.
3. **Start `release-db-members-production.yml`** on `main` at the reviewed
   commit (section 4). **There is no reviewer pause: starting it authorises the
   whole run, apply included.** Wait for success.
4. **Member database check**: `deploy-db-members-production.yml`, mode check, on
   `main` at its current tip. Note the run id (valid 24 hours).
5. **Deploy post-media to member Production** at that same commit, then verify:
   ```bash
   git fetch origin main && git checkout --detach origin/main
   ```
   ```bash
   node scripts/functions/deploy.mjs deploy --target member-production --function post-media --commit "$(git rev-parse origin/main)" --operator founder --confirm "DEPLOY post-media TO brfdqkondnnzsguailcc" --db-check-run <step 4 run id>
   ```
   Then run `verify-functions.yml` (target member-production, function post-media).
6. **Baseline closed-check**: `members-poster-backfill.yml`, mode `closed-check`.
   It must pass (the route is closed before any key exists).
7. **Count**: the same workflow, mode `count`. Note the number without a poster (N).
8. **Set the temporary key** (function secret and the members-production
   environment secret; values typed only into the prompts, never chat).
9. **Run**: mode `run`, `expected_without` = N, limit N (or 25 at a time). The
   run fails on any change to views, sessions, qualifications, awards, points,
   loyalty or money tables, a lost poster or a lost video. Live members can
   move a view or session row during the run; that fails it safely (no poster
   is replaced): revoke, then decide.
10. **Revoke both copies of the key immediately, whether the run passed or failed.**
11. **Closed-check again**: mode `closed-check`. It must pass: the proof the
    route is inaccessible.
12. **Turn `visual_first` on** in Control Center ("Visual first").
13. **Smoke check** part 2 (section 7), including one real new video upload
    that gets its poster.
14. **Ledger PR**: record the database apply (`appliedThrough`, evidence log)
    and the post-media deployment (`config/function-deployments.json`).

## 7. Verification

Before merge (on this branch): `npx tsc -b`, `npx vitest run`,
`node --test scripts/*.test.mjs`, `npm run build`,
`node scripts/check-rpc-compat.mjs`; CI on #418 (all required checks, including
the real member Production bundle check).

Part 1, after step 1 (app.splitpost.ca, phone and desktop, light and dark, no
console errors): Cobalt header; Fine Frame Clique; videos fill the frame and
play whole in full screen; Create offers Quick Picks and a text post still
publishes; Discover, Activity, Profile, Saved open with data; build tag equals
the merge commit.

Part 2, after step 12: a member publishes a photo and a video with captions; a
text-only post is refused with "Add a photo or video to post"; Home, Discover,
search, recommendations, reposts and other members' profiles show no text-only
posts, with counts, paging and empty states right; the author still sees their
own text posts; comments and written reactions work; existing videos show real
posters; a new video upload gets its poster.

## 8. Rollback

* Visual first: turn `visual_first` off in Control Center. Every list returns at
  once; nothing was deleted.
* Frontend: Vercel instant rollback to the current Production deployment
  (`main` at b2fab570). With the database ahead, the earlier app keeps working
  (migrations are forward compatible).
* Database: forward only; no down migration. A defect is fixed by a forward
  migration through the same workflow.
* post-media: `scripts/functions/deploy.mjs rollback` to v9 (1d3a1f9b) with its
  phrase and a database check run.
* Posters: a stored poster is never replaced; the original video is untouched.

## 9. Checklist

- [ ] #414, #424 and #425 merged into `staging`; #418 refreshed once; CI green
- [ ] Founder device review on Staging
- [ ] Switch states read (section 5)
- [ ] Founder approves #418; merge; smoke check part 1
- [ ] Plan mode lists exactly the five migrations; backup confirmed
- [ ] Release workflow succeeded (no reviewer pause)
- [ ] Database check run; post-media deployed and verified
- [ ] Baseline closed-check; count N; key set; run passed; key revoked; closed-check passed
- [ ] `visual_first` on; smoke check part 2 including a new upload's poster
- [ ] Ledger PR (apply and post-media deployment)
