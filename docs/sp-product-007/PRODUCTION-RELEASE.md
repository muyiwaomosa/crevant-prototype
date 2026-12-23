# SP-PRODUCT-007 Porcelain: Production release candidate

Status: **candidate, not approved.** Nothing here has been merged into `main`,
deployed, applied to member Production or switched on there. Every Production
step below is the founder's, after the founder's explicit approval.

Prepared under the release process in docs/RELEASE-GOVERNANCE.md and
docs/MEMBER-PRODUCTION.md, following the earlier candidates
(muyiwaomosa/crevant-prototype#382 for SP-PRODUCT-006A, and the SP-PRODUCT-003
candidate): a branch cut from `main`, carrying the Staging work unchanged, as a
draft pull request into `main`.

## 1. What the release is

**A frontend release with held migrations.** Merging into `main` deploys the
Porcelain member app to app.splitpost.ca (Vercel project splitpost-app).
`design_v2` is already on in Production, so Porcelain replaces the Signature
screens for every member as soon as it merges. Porcelain Create also needs
`composer_v2` and `live_camera` on; with either off, Create stays as before.

The four SP-007 migrations travel with the code but stay **held** from member
Production (`supabase/members-held-migrations.txt`), exactly as on Staging. The
member Production database workflow never pushes a held migration, so **no
database step is part of this release.** The app works against member
Production as it is today (applied through 20270129200000):
`scripts/check-rpc-compat.mjs` is clean, and every newer call is allowlisted
with its fallback.

**No Edge Function deploy is needed.** Member Production runs post-media v9 at
1d3a1f9b (`config/function-deployments.json`). The only post-media change since
is the keyed `/poster-backfill` route (#411), which refuses on the member
Production project whatever key is presented
(`posterBackfillAllowedFor`, unit tested). Video posters for new uploads use the
existing video-poster action that v9 already has.

How the branch was built: `main` at b2fab570, then the Staging tree at the
candidate commit, minus the exclusions in section 3. `scripts/branch-drift.mjs`
shows every remaining difference from Staging is expected (class a).

## 2. Inventory

### Product changes included (all squash merged into `staging`, CI green)

| PR | What members see |
|---|---|
| #387 | Porcelain foundation: palette, fonts, badge header, thin points bar |
| #389 | Home: portrait Clique strip, Home re-tap, text post tiers, feed placement |
| #391 | Discover tabs, one profile layout, nonfinancial Support |
| #392 | My Split snapshot and one Activity destination |
| #394 | Conversations v2 (client reads new fields only where present; migration held) |
| #395, #398 | Porcelain Create: full-screen capture and preview |
| #399 | Floating reaction identity |
| #400, #412 | Header (Option A: Activity, Insights, Settings; no Search on Home), Fine Frame Clique, Manage Clique, Activity restored |
| #401 | Video thumbnails: branded placeholder, length on tiles, poster retry |
| #402 | Create: Quick Picks sheet (Library, Photo, Video) |
| #403 | Separate original and reaction video limits. Inert on Production: originals keep 300 s until the server reports a longer limit, which only the held extended video work (#406) would do |
| #404 | Visual first composer (see blocker B1) and the held visual_first migration |
| #405, #411 | Poster backfill (owner list; Staging runner). Migrations held |
| #410 | Media consistency: photos and videos share one feed frame |
| #415 | Feed videos fill the frame (cover), whole in full screen; no visible "Video, 0:34" line |

Test and tooling changes that travel with them: #393 (drift check), #396,
#407 hosted rows, #408, #409, #413 (Staging acceptance), and the guard test
updates the drift check lists as class (b) (`check-rpc-compat.test.mjs`,
`db-tls.test.mjs`, `test-guards.sh`, `members-workflows.test.mjs`,
`staging-release-workflows.test.mjs`).

Pending at the time of writing (re-synced once when they merge): #414 (Clique
strip performance, held migration 20270130900000), #416 (CI ffmpeg repair),
#417 (SP-ACT-001 hosted rows). None of them changes what member Production
runs: #414's migration is held, the other two are CI and tests.

### Migrations (all held from member Production)

| Version | What | Production | Rollback (Staging script, phrase inside) |
|---|---|---|---|
| 20270130400000 sp007_conversations_v2 | app_my_conversations and app_activity_summary gain fields | Held. **Cannot** be released alone: it redefines app_activity_summary, which the older held 20270129400000 (SP-005D) defines (held guard R1) | scripts/db/staging-rollback-sp007-conversations-v2.sql |
| 20270130500000 sp007_visual_first | visual_first switch (created off), social.post_listable, listings filter | Held. **Cannot** be released as written: redefines app_features, which the older held 20270129800000 defines (R1), and names the held switches feedback_recognition and sequenced_mentions (R2). See blocker B2 | scripts/db/staging-rollback-sp007-visual-first.sql |
| 20270130600000 sp007_video_poster_backfill | owner adds a missing poster; app_my_videos_without_poster | Held. Passes the held guard on its own (checked), so it could be released later as an independent migration by a reviewed PR | scripts/db/staging-rollback-sp007-video-poster-backfill.sql |
| 20270130700000 sp007_video_poster_runner | svc_videos_without_poster (service only) for the Staging-only route | Held. Not needed: the route refuses on Production | scripts/db/staging-rollback-sp007-video-poster-runner.sql |
| 20270130900000 sp007_clique_fast (#414, once merged) | stored, indexed visual-first flag for the Clique strip | Held, with 500000 | its own rollback script in #414 |
| 20270130800000 extended video (#406) | not merged | **Excluded** | |

The guard results above come from `scripts/db/members-held-guard.mjs` run on a
scratch copy with each migration moved from the held list to the independent
list (nothing committed).

### Switches and settings on member Production

| Setting | Today | This release |
|---|---|---|
| design_v2 | on | unchanged; Porcelain appears |
| composer_v2, live_camera | to confirm (read-only SQL, section 5) | unchanged; Porcelain Create needs both on |
| visual_first | does not exist (migration held) | stays absent, so off |
| video_posts, video_playback | on (check 036, Nov 29) | unchanged |
| photos_enabled | on (approved, founder-only per config) | unchanged |
| photos_audience | **unconfirmed** (records conflict) | unchanged; see B1 |
| Economics, live_points, ads, SP-005 and SP-006 switches | off / unchanged | unchanged |

### Workflows

Staging workflows changed (owner-only, staging-only, travel with the release):
`staging-acceptance.yml` (visual first rows), `staging-sample-media-upload.yml`
(poster batches). No Production workflow changes.

## 3. Kept out, and how

| Item | How it is kept out |
|---|---|
| Extended video (#406, 20270130800000) | not merged; not on Staging, so not in the branch |
| `staging-sp007-switch.yml` and its script and test (#407) | removed from this branch (founder: no additional switch automation); stays on `staging` only. Founder may choose to include it instead |
| SP-005 economics, revised engine, Champions, permanence, waitlist waves, dashboards | migrations stay in the held list; frontend already on `main` behind switches that stay off |
| visual_first on Production | migration held; switch absent |
| Poster runner on Production | route refuses the Production project; migration held; workflow targets Staging only |
| Advertising | `adsApproved` false; unchanged |

## 4. Blockers and decisions

**B1. Visual first composer ships with the frontend (decision, blocking).**
The composer's "add a photo or video" rule is client-side and not gated by the
visual_first switch (`src/app/media.tsx`, `mediaRequired = !reactionTo &&
!allowText`; only Control Center passes `allowText`). So merging this candidate
means members on Production can no longer create text-only posts, even with
visual_first absent. Existing text posts still show (the server filter is off).
If photos are founder-only on Production, members could then post video only
(Create offers Photo only where `app_photo_status` is true for the caller).
Choose one:
* **(a) Recommended:** gate the composer rule on the visual_first switch (a
  small Staging PR, re-synced here), so Production keeps text posts until the
  founder separately approves visual first there.
* **(b)** ship the visual first composer to Production, which first needs the
  photo audience confirmed as `members` (section 5) and the founder's Production
  approval of D1 to D4.

**B2. visual_first cannot reach member Production yet (not blocking this
frontend release).** As written, 20270130500000 fails the held guard against the
older held SP-005 migrations. Releasing it needs either those held migrations
released first, or a reviewed Production-compatible variant; plus #414's
performance fix and photos open to members. This is outside the 2 to 4 hour
window and needs its own founder decision.

**B3. Photo audience unconfirmed (insufficient data).** `config/member-production.json`
says photos are approved for founder-only posting; the v1.3 README says members.
No existing check reports the audience (check 013 checks the mechanism, not the
value). The founder's read-only SQL is in section 5.

**B4. Hosted acceptance gaps (insufficient data).** Not yet measured on hosted
Staging: video fill in the feed (ux13 MW measured photos only), real poster
frames (awaiting the founder's post-media Staging deploy and the poster batches),
SP-ACT-001 rows 9, 19, 22 (#417). These are Staging evidence items for the
founder's acceptance, not Production steps.

## 5. Read-only Production check (founder runs, SQL Editor, project brfdqkondnnzsguailcc)

There is no read-only workflow mode that reports the photo audience, and
Production workflows need the founder's authorization to start. This SQL only
reads, inside a read-only transaction that is rolled back:

```sql
begin transaction read only;
select photos_enabled, photos_audience, photo_storage_cap_bytes is not null as cap_set
  from ops.media_settings where id;
select feature, enabled from ops.feature_switches
 where feature in ('design_v2','composer_v2','live_camera','video_posts','video_playback','visual_first')
 order by feature;
select action, actor, occurred_at, ok from ops.media_admin_events
 where action in ('audience_changed','settings_changed')
 order by occurred_at desc limit 5;
select count(*) filter (where p.media_kind is null) as text_only_live_posts,
       count(*) as live_posts
  from social.posts p where p.deleted_at is null and p.hidden_at is null;
rollback;
```

Send back the rows (no credentials). The last query only sizes B1 (how much of today's feed is text only); the
first three answer B3 and the switch states.

## 6. Founder steps, in order

1. Run the read-only SQL (section 5) and share the result.
2. Decide B1 (a or b). With (a), Claude opens the Staging PR, merges it when
   green, and re-syncs this branch once.
3. Decide whether `staging-sp007-switch.yml` stays out (default) or is included.
4. Review the Staging candidate on your devices (Home, Discover, Create, Activity,
   Profile at 320, 360, 390 and 430 px, light and dark), with the hosted
   acceptance evidence.
5. Approve this pull request explicitly.
6. Squash merge into `main` (you, or Claude once you say so). Vercel deploys
   app.splitpost.ca. No database workflow, no Edge Function deploy, no switch.
7. Smoke check on Production (section 7).
8. If anything is wrong: Vercel instant rollback (section 8).

Not part of this release, each a later separate approval: visual_first on
Production (B2), releasing 20270130600000, a Production poster run, widening
the photo audience (docs/EARLY-ACCESS-ACTIVATION.md step 5b, phrase `OPEN PHOTO
POSTING TO ALL MEMBERS`).

## 7. Verification

Before merge (on this branch): `npx tsc -b`, `npx vitest run`,
`node --test scripts/*.test.mjs`, `npm run build`, `node scripts/check-member-app-bundle.mjs`,
`node scripts/check-rpc-compat.mjs`; CI on the pull request (all required checks,
including the real member Production bundle check).

After merge, on app.splitpost.ca, phone and desktop, light and dark, no console
errors:
* Home: header Activity, Insights, Settings; Fine Frame Clique with Manage Clique; videos fill the frame, whole in full screen.
* Create: Quick Picks; publish a video with a caption; with B1 (a), a text post still publishes.
* Discover, Activity (Conversations filter), Profile, Saved open with data.
* Existing text posts still visible (visual_first absent).
* Build tag matches the merge commit.

## 8. Rollback

* Frontend: Vercel instant rollback to the current Production deployment
  (main at b2fab570). No data to undo.
* Database: nothing applied, nothing to roll back. The Staging rollback scripts
  in section 2 stay for Staging and any later Production release.
* Edge Functions: nothing deployed.

## 9. Checklist

- [ ] Read-only SQL result recorded (B3)
- [ ] B1 decided; if (a), Staging PR merged and this branch re-synced
- [ ] #407 inclusion decided
- [ ] #414, #416, #417 merged into `staging` and re-synced once
- [ ] CI green on this pull request
- [ ] Founder device acceptance on Staging
- [ ] Founder's explicit Production approval
- [ ] Merge, smoke check, record the release
