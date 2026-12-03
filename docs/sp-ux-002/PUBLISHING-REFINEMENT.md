# Publishing refinement (SP-UX-002, Cobalt Signature)

A minor UI refinement of how a member publishes a post, following the founder's
"Minor UX Refinement: Content Publishing Experience" request. Frontend only: no
migration, no RPC change, no Edge Function change, no new feature switch. It
works against today's member Production database (check-rpc-compat and the
Production compatibility sweep stay green). Nothing is deployed or activated.

Branch `claude/ux-publishing-refinement`, from `origin/main` at 271fdf5.

## 1. Verdict on non-blocking publishing

**A small change, not a material architectural one.** The publishing steps were
already plain async calls (`api.uploadPhoto`, `prepareAndUpload` for video,
`app_create_post` through `createPost`, `createPhotoPost` and
`createVideoPost`). Only the place that held them was the composer component.
Moving that holder into one React context in the members area
(`PublishingProvider`, mounted inside the member layout) lets a publish
continue while the member moves between pages. No server, Storage, Edge
Function, service worker or background upload mechanism was added, so no
founder approval gate is triggered.

What it does **not** do: survive a reload or a closed tab. The work, the photo
and the video live in this tab's memory. While a publish is on its way the
browser asks before the tab is closed or reloaded, and the wording says "Keep
Splitpost open until it's live." Nothing claims the upload continues after the
browser is closed. Making it survive a closed tab would need a service worker
or a server side upload queue, which is the material change the founder asked
us not to make; it is not built.

## 2. Assessment of the path as it was (origin/main)

| Area | How it worked | Finding |
|---|---|---|
| Post creation | `PostComposer` (src/app/media.tsx) built a `NewPost` and called the page's `onPost`; Create called `createPost`, `createPhotoPost` or `createVideoPost`, then `categorize` | Sound. The server returns the new post's id only after the insert commits: that is the server confirmed status |
| Photo upload | Photo prepared in the browser when chosen (`preparePhoto`, at most 1600 px JPEG), sent on Post to `post-media/photo` through `functions.invoke` | One request, no progress events exist for it, so any percentage would be invented |
| Video upload | Chosen file checked, converted if needed, uploaded with the resumable protocol in 6 MB chunks, checked by `post-media/video-verify`, poster added (`prepareAndUpload`) | Real progress exists for conversion and for each finished chunk. The upload resumes after a lost connection (up to 8 tries) |
| Processing states | "Checking your video…", "Preparing your video… 41%", "Uploading your video… 70%", "Making sure it plays everywhere…", "Ready to post: 0:20, 1280 x 720." | Technical stages and percentages were the dominant elements |
| Error handling | `messageFor` maps every refusal to a member sentence; MEDIA-UNREACHABLE diagnostics | Good; kept unchanged |
| Duplicate prevention | One request id per post content, reused on retry; the server returns the existing post for a repeated id; a `sending` ref blocks double taps | Good; kept unchanged |
| Lifetime | `useVideoJob` aborted the video when the composer unmounted; the photo upload and the post ran inside the composer's submit | Leaving Create stopped a video; nothing followed the member |
| Reload or tab close | Lost, without warning | Still lost (see above), now with a warning |

## 3. What changed

* **State machine** (`src/app/publishing.ts`, framework free): `VideoTask` (the
  same pipeline, held outside any component) and `PublishJob` (photo send, the
  video, then the post). Phases: preparing, sending, processing, posting, live,
  failed. Progress is a measured fraction or null; there is no estimate. It
  notices "taking longer than usual" (no measured progress for 20 s) and an
  offline connection.
* **App level store** (`src/app/publishingStore.tsx`): `PublishingProvider`
  keeps each publish from Create; `PublishingIndicator` is a compact line under
  the header on every page (thumbnail, status, slim line, Try again, Edit, View
  post); `ProgressLine` is the 4 px Cobalt line (determinate only with a
  measured value; otherwise a soft travelling segment, or a still faint line
  with reduced motion).
* **Composer** (`src/app/media.tsx`): the preview and the caption stay on screen
  while publishing, with the status right under them. On Create, Post can be
  pressed while a video is still getting ready. If the member stays, Create
  closes to Home with "Your post is live!" exactly as UX-46 did; if they leave,
  the line follows them. A failure shows "Your post couldn't be published." with
  the real reason and Try again, keeping the photo or video and the caption.
  An expired photo upload is sent again automatically on Try again (the server
  checks it again). Refusals the member must fix (limits, unusable files) offer
  Edit instead of Try again.
* **Wording**: "Publishing your post…", "Getting your video ready…", "Getting
  your photo ready…", "Your post is live!", "Your post couldn't be published.",
  "Ready to post · 0:20", "You can keep writing while it gets ready.", "You're
  offline. We'll carry on when your connection is back." (video upload only,
  because it really resumes) or "You're offline. Check your connection.",
  "This is taking longer than usual. Keep Splitpost open." `POSTED_TOAST` is now
  "Your post is live!".
* **Reduced motion**: every transition and the indeterminate animation are
  `motion-safe` only.

* **One publish at a time from Create** (follow-up, founder check c): while a
  post is publishing, Create lets the member draft another; Post waits with
  "Your other post is still publishing. You can post this one as soon as it's
  live." and becomes available once the first is live. One publish stays in
  flight, nothing interrupts it, and each post keeps its own request id, so
  neither is stored twice. A video chosen for the second post still starts
  getting ready straight away (its checks and errors show early, as before).

## 4. What did not change, and why

* Every safeguard: browser checks (`preparePhoto`, `checkVideo`), the post-media
  function and its checks, the signed resumable upload token, the server's video
  check, storage caps and daily limits, request ids, moderation, the switches.
  The same calls are made in the same order.
* Real error reasons, including MEDIA-UNREACHABLE and the HEVC advice: they are
  the useful member facing reason when something actually fails.
* The founder's Official post composer and the device test page
  (`/app/video-test`, founder and testers) keep their in place behaviour; the
  device test page keeps its technical detail on purpose.
* No background upload after the tab closes, no service worker, no server
  change (see section 1).
* A topic that fails to save after the post is stored still shows as a failure
  (as before); Try again returns the same post (same request id) and saves the
  topic.

## 5. Tests

* `src/app/publishing.test.ts` (17): wording (founder's words, no technical
  terms in any normal state, real reasons on failure), the state machine for
  text, photo and video, slow connection, interruption, failure then retry,
  lost answer after the server stored the post, expired upload, no duplicate on
  double start, hand over from composer to publish.
* `src/app/app.test.tsx`, "publishing refinement" (6): text, photo and video on
  Create; success only after the server answers; leaving Create and the line
  following to "live"; failure away from Create with Try again (posted once);
  Edit restoring the caption; offline, and the close-tab prompt.
* `e2e/publishing-journey.e2e.cjs` via `scripts/e2e/publishing-journey.sh`
  (57 checks, local Supabase with Storage and the Edge runtime, 390 and 1280 px):
  held server answer, throttled photo and video uploads, an aborted photo
  request, an aborted video chunk, a dropped connection, every primary
  destination during publishing, a second post meanwhile, responsiveness while
  a video is converted, reduced motion, WCAG 2.2 AA and CSP.
* `src/app/app.test.tsx`, "across every destination, and a second post
  meanwhile" (1): the six destinations, then the waiting second post, each
  stored once.

## 5a. Founder acceptance checks (verified before staging)

| Check | Evidence |
|---|---|
| a. The compact line feels native to Cobalt Signature | Card, type and Cobalt line from the design tokens; previews 3, 6, 7 and 8; founder visual acceptance on staging (row 77) |
| b. Publishing continues across Home, Discover, Clique, My Split, Profile and Settings | vitest "across every destination"; journey visits all six during a throttled video upload at 390 and 1280 px, the line present and the publish active on each, then one post |
| c. Another post during an active upload | vitest and journey: the second post drafts, Post waits with the message, then posts once; the video post is stored once |
| d. Video publishing does not slow the app | Journey step 6, below |
| e. Success and retry accurate and server confirmed | State machine tests; journey checks no confirmation and no stored post while the server answer is held, and one post after every Try again |

**Responsiveness (check d)**, journey step 6: a 20 s 1080p clip converted in
the browser (headless Chromium, 390 px, local stack). Navigation is click to
the next painted frame across Discover, My Split and Home; scrolling is a
300 px scroll to the second frame; the stall is the longest delay of a 50 ms
timer.

| | Navigations | Navigation median | Navigation max | Scroll median | Long tasks (over 50 ms) | Worst stall |
|---|---|---|---|---|---|---|
| Nothing publishing | 6 | 73 ms | 100 ms | 28 ms | 0 | 9 ms |
| While the video is prepared | 12 | 202 ms | 294 ms | 23 ms | 0 | 27 ms |

Navigation is slower while the browser converts the video (the conversion
shares the processor) but stays well under a third of a second, with no long
task and no visible stall. The check is deliberately loose (every navigation
under 3 s, median under 1 s or four times idle) so slower CI machines don't
fail it; the numbers are printed as METRIC lines on every run. A real phone
will be slower than this machine: row 80 on staging is the real test.

## 6. Previews

`docs/sp-ux-002/publishing-previews/index.html`: before (origin/main) and after,
390 and 1280 px at device scale 2, taken with `e2e/publishing-screenshots.cjs`.

## 7. Staging acceptance

Rows 65 to 81 (77 to 81 are the founder's acceptance checks), "Publishing experience", in `docs/STAGING-ACCEPTANCE.md`.
