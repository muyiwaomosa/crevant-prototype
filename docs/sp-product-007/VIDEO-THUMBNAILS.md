# SP-PRODUCT-007: video thumbnails (investigation and proposal)

Status: the frontend part is on Staging. The backfill and the server-side poster are **proposals only**: they need a
migration and an Edge Function deploy, which wait for founder approval. Nothing here touches Production.

## What the hosted run showed

In hosted v1.3 run 51318176796 (Staging 79c516a4), the video tiles in Discover were flat beige with a small play mark.
A just-published video showed a dark box on its post page.

## How posters work today

1. The browser makes the poster at upload time (`posterFrom` in `src/app/videoPrep.ts`). It takes one frame about a
   second in, draws it to a canvas, and sends a JPEG to `post-media/video-poster`.
2. The Edge Function runs the photo checks, stores an 800 px copy in the private `post-videos` bucket, and calls
   `svc_video_poster_stored`. That sets `media_uploads.feed_bytes`.
3. Feeds report `media.poster = feed_bytes is not null` (`social.post_media_json`). Links are signed for 30 minutes and
   only for viewers allowed to see the post.
4. Grids ask only for the poster link, never for the video:
   - The Porcelain mosaic (Discover, Saved, Search) showed a **neutral tile** whenever there was no poster.
   - The classic tiles and profile grids (`VideoThumb`) fall back to the first frame, reading only the start of the
     file once the tile is near the screen.

## Findings

| Finding | Kind | Evidence |
|---|---|---|
| The Porcelain mosaic painted videos without a poster as a flat `ink-200` tile, which reads as empty. | Confirmed defect (design) | `TileVideo` in `mosaicGrid.tsx` before this change; the m03-discover screenshot. |
| Making the poster is best effort and fails silently. If `posterFrom` returns null (no frame loaded in 15 s, seek timeout, no canvas) or the upload is refused, the post publishes with no poster, and nothing retries or records it. | Confirmed (code) | `prepareAndUpload`: "The poster is a nicety". The catch sets `poster = false`. |
| A poster can't be added once a video is published. `svc_video_poster_stored` only accepts uploads that are `pending` or `stored`. | Confirmed (code) | `20261213000000_video_posts.sql`, line 755. |
| Posters do work on desktop Chromium. The local video journey asserts a signed poster on the published post. | Confirmed | `e2e/video-journey.e2e.cjs`, line 291. |
| Why the Staging videos in Discover have no poster: iPhone Safari frame loading, posts made before posters, or refused uploads. | Insufficient data | Needs a read-only count of `media_uploads` where `kind = 'video'` and `feed_bytes is null`, by date and user agent. There is no read path without new secrets. |
| Signed links, storage permissions and expiry as the cause. | Unlikely (potential risk only) | Tiles with no poster never ask for a link. An expired poster link falls back to the placeholder via `onError`. |
| The dark box on the post page right after publishing is the player's `surface-media` background while metadata loads, for a video with no poster. | Potential risk | `PostVideo` uses `#t=0.1` with `preload="metadata"` when there's no poster. |

## Shipped on Staging (frontend only)

- A shared, branded `VideoPlaceholder`: midnight to cobalt, with a seafoam play disc.
  - It is used by the mosaic (Discover, Saved, Search) when there's no poster, or when the poster fails to load.
  - `VideoThumb` (profile grids, Reactions, Reposts, Home tiles) uses it as the layer under the poster or first frame.
- The video badge on mosaic tiles now shows the length, and the length is in the tile's accessible name.
- Unchanged:
  - grids never hold a `<video>` element in the mosaic, and never download a video file
  - thumbnails never open a playback session, so no qualified view is counted
  - every link stays signed, short-lived and authorized

## Posters for new uploads

### Shipped on Staging in this PR (client only, no approval needed)

- `posterFrom` waits for the frame to be presented (`requestVideoFrameCallback`, where the browser has it) before it
  draws. That is the most likely cause of blank or missing posters on slower decoders.
- `prepareAndUpload` makes a second attempt:
  - It uses a frame near the start (0.1 s).
  - When the file was converted, it reads the device's original file.
  - It sends a refused poster upload once more. Two attempts at most, then the post publishes without a poster, as
    before.
- Unit tests: `videoPrep.test.ts`, "a poster that fails once is tried again" and "a refused poster upload is sent once
  more".

## Implemented on Staging: P1 and P2 (founder approval, Dec 23)

The founder approved P1 and P2 for Staging. What was built, against the proposals below:

- **Migration** `20270130600000_sp007_video_poster_backfill.sql`, held from member Production (development and Staging
  only; Production needs separate approval). Rollback: `scripts/db/staging-rollback-sp007-video-poster-backfill.sql`,
  tested by `scripts/db/rollback-sp007-video-poster-backfill-test.sh`.
  - `app_video_upload_paths` also answers for the caller's own published video with no poster, on a live post (not
    deleted, not hidden by moderation). Open uploads keep their 24 hours.
  - `svc_video_poster_stored` also records that poster, only while there is none: a poster is never replaced.
  - `app_my_videos_without_poster(p_limit)` lists at most three of the caller's own live posterless video posts,
    newest first. Read only, owner only, nothing while video playback is off.
- **Edge Function: no change and no deploy.** The `video-poster` action has no status check of its own. It asks
  `app_video_upload_paths` as the caller, so widening that answer in the database is enough. Its other two callers stay
  closed to a published video: `video-test-link` needs a stored device test, and `video-verify`'s only write accepts a
  pending upload alone (`scripts/post-media-function.test.mjs` pins all three).
- **Backfill** (`src/app/posterBackfill.ts`): on the owner's own profile only, about 4 seconds after it opens, at most
  three posters, one at a time. Each one uses the video's own signed link with `preload="metadata"` and one seek (never
  played, never the whole file), then the existing poster upload. It is skipped under Save Data, in a hidden tab, and
  where the database doesn't have the list (member Production). Nothing records a view or earns points. Viewers never
  run it, and grids still never load a video.
- **Post page:** a posterless video shows the branded placeholder until its first frame is drawn, instead of a dark box.
- **Tests:**
  - SQL: `supabase/tests/140_sp007_video_poster_backfill.sql` (catalog, Staging safe) and
    `supabase/tests-local/99991_sp007_video_poster_backfill.sql` (owner only, at most three, never replaced, removed
    posts refused, playback off, nothing else written)
  - unit: `src/app/posterBackfill.test.tsx`, `src/app/api.posterBackfill.test.ts`, the post page case in
    `src/app/app.test.tsx`
  - hosted: J2 (a visitor's browser makes no backfill request in 5 seconds on another profile) and J3 (the owner's
    profile asks at most once and uploads at most three) in `e2e/hosted/sp-ux-002-v13.hosted.cjs`

### Proposal P1: the owner can add a poster after publishing (migration + Edge Function deploy, approval needed)

This removes the "no second chance" gap. It is also what the backfill below needs.

- **Migration** (new file, Staging first; member Production only on separate approval):
  - `create or replace function public.svc_video_poster_stored(p_upload uuid, p_bytes integer)` keeps its checks.
  - Status widened from `('pending', 'stored')` to `('pending', 'stored', 'published')`. The status names come from
    the `media_uploads` check constraint.
  - Only uploads whose `feed_bytes is null` can be set this way, so a published poster is never replaced.
  - New `public.app_my_videos_without_poster(p_limit int default 3)`: security definer, read only, returns
    `(post_id, upload_id)` for the caller's own published videos with no poster, newest first.
- **Edge Function** `post-media/video-poster`: unchanged. It already checks that the caller owns the upload
  (`ownUpload`) and runs the photo checks. The only change is the status it accepts (through the migration). No deploy
  is needed unless the handler's own status check also needs widening; that is confirmed when written.
- **Rollback:**
  - Re-apply the previous body of `svc_video_poster_stored`.
  - Drop `app_my_videos_without_poster`.
  - Posters already added stay valid. Removing them would be a separate, optional queued deletion.
- **Cost:** none. Posters are 800 px JPEGs, under 200 KB each, in the existing bucket. No new services.
- **Tests:**
  - an SQL acceptance case: the owner can add a poster to their published video; another member can't; a second poster
    is refused
  - an Edge handler unit test for the published status
  - an integration test that publishes with no poster, adds one, and checks the feed reports `poster: true`

## Proposal P2: safe backfill for existing videos (needs P1)

1. When the owner opens their own profile, their browser asks `app_my_videos_without_poster(3)`.
   - For each result, it opens the signed link with `preload="metadata"`, waits for one frame, draws it and sends it
     through the existing upload.
   - At most three a visit, one at a time, skipped under Save Data. It reads only what one frame needs.
2. Viewers never generate thumbnails. They see the branded placeholder until the owner's poster exists.
3. Nothing runs server-side and nothing is bulk-downloaded. No Production run without approval.
4. Progress is measurable with a read-only count of videos without posters, before and after, on Staging.

## P3: posters for existing videos, without waiting for their creators (Staging, Dec 23)

P1 and P2 only help when a creator opens their own profile. Sample creators and quiet members never do, so their videos
keep the navy placeholder in Discover, search and profile grids. The founder asked for a backfill that doesn't depend on
creators coming back. This is it.

### How it works

1. **Migration 20270130700000** adds one read, `public.svc_videos_without_poster(p_limit, p_upload)`. It's service role
   only and read only. It lists published post videos without a poster on live posts (not deleted, not hidden), newest
   first, at most ten. Given an upload id, it answers for that one video only while it still has no poster.
2. **post-media gets one keyed route**, `/poster-backfill`, in its own section of `handler.ts`:
   - It refuses with 404 unless the function runs on the Staging project or local Supabase (`posterBackfillAllowedFor`).
     On the member Production project it refuses whatever key is presented. A unit test checks this against the real
     project references.
   - Then it needs the sample media key (`SAMPLE_MEDIA_KEY`). Correction (Dec 23): that key was revoked after Gate 3 (Dec 8), so it was NOT set on Staging; the founder set a temporary key for run 51444598565 and revoked it afterwards.
   - `list` returns at most ten videos with a 10 minute signed link each.
   - `store` takes one JPEG for one listed upload. It asks the database again, runs the photo checks (full decode under
     limits, fresh encode at most 800 px and 200 KB), writes the poster path the database chose, then calls the existing
     `svc_video_poster_stored`, which records a poster only while there is none.
3. **The workflow** is the registered `.github/workflows/staging-sample-media-upload.yml` ("Sample creator media upload
   on staging"). GitHub only starts a workflow whose file is on `main`, so the poster steps live in this one, which is
   already on main, uses the same key, and has the same guards (owner only, staging branch, release gate, typed project
   reference, staging environment). Two reserved values of its existing `batch` input select them, so no new input is
   needed:
   - `posters-count` is read only: live post videos with and without a poster, plus the view and award counts.
   - `posters-run-<N>` (N from 1 to 25) takes the counts, adds at most N posters with `scripts/media/poster-backfill.mjs`,
     then takes the counts again. The run fails if any view, video session, qualification, points or loyalty count moved.
   - The script reads one representative frame of each video with ffmpeg on the runner (a second in, the most typical of
     the next 30 frames). It reads only the byte ranges ffmpeg asks for, through a local counting proxy, so every run
     reports the real transfer.
   - The database URL (counts) and the key (posters) are never given to the same step.

### What it never does

- It never plays a video, and never writes a view, qualified view, video session, award, points or ledger row. The local
  SQL test `99992_sp007_video_poster_runner.sql` seeds view rows and proves every count, and every view row, is unchanged
  after listing and storing. The workflow re-checks the counts on Staging itself.
- It never replaces a poster. Running it again just moves on to the videos that still have none.
- It never prints a link, a path, a member or the key. Each video is logged by the first eight characters of its upload id.
- It has no Production path: the script only knows the Staging project, the workflow only the Staging environment, and the
  route refuses on the member Production project.

### Founder steps (Staging only)

1. Deploy post-media to Staging (`docs/FUNCTIONS-DEPLOYMENT.md`), from a clean checkout of `origin/staging` at the
   commit to deploy (the merge commit, or a later staging tip that also carries other post-media changes):
   `node scripts/functions/deploy.mjs deploy --target staging --function post-media --commit <full sha> --operator <your label> --confirm "DEPLOY post-media TO kpudeppgokpjhvaqrprn"`
   Then verify it with `verify-functions.yml` (target staging, function post-media).
2. Run **Sample creator media upload on staging** from `staging` with batch `posters-count`, then `posters-run-10`, and
   repeat `posters-run-10` until `without` reads 0 (or only videos ffmpeg can't read remain; the log names them).

### Production proposal (superseded: see PRODUCTION-POSTER-BACKFILL.md, founder-authorised run, prepared Dec 23)

Same route and workflow shape, run against member Production only after the migration is approved and released there,
post-media is approved there, and a Production version of the workflow is reviewed. Costs:

- **Egress:** one frame needs the file's index plus about a second of video. At 720p and 2.5 Mbps that's roughly 0.3 to
  1.5 MB a video (the Staging run reports the measured average and maximum; use those). For 1,000 videos that's at most
  about 1.5 GB, well inside the 250 GB of egress the Pro plan includes. Even fully as overage at US$0.09/GB it's about
  US$0.14 per 1,000 videos.
- **Storage:** at most 200 KB a poster, so at most about 200 MB per 1,000 videos.
- **Compute:** a few seconds of runner time per video on GitHub Actions; no new service.
- **Prerequisite:** an authorised read-only count of Production videos without a poster, so the run size is known first.

## Rollback

- P3: `scripts/db/staging-rollback-sp007-video-poster-runner.sql` drops the list (posters already added stay). The route
  then answers unavailable; redeploying the previous post-media removes it.
- The frontend change is a pure render change: revert the PR.
- The proposals add no data that would need removing.
