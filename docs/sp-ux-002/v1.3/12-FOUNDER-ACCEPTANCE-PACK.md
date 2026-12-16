# SP-UX-002 v1.3 — Engagement & Experience Update: founder acceptance pack

Prepared December 10, 2026. Everything here is on **Staging only** (project `kpudeppgokpjhvaqrprn`). Nothing touches member Production, Gate 4, any genuine member's points or rewards, or any policy. The screenshots are kept privately and are not in this repository.

## 1. Where things stand

| Item | Status |
|---|---|
| Full v1.3 code on Staging, six migrations applied | Done (PRs 278, 279, 280, 281 merged to `staging`) |
| Your Staging SQL (01 activation, 02 review seed) | Done, accepted by you on Dec 10 |
| Community Champions technical acceptance | **Formally closed by you on Dec 10**, including the four immediate privacy enforcement requirements and the copy correction |
| Twelve hosted journeys, mobile and desktop | **All twelve pass at both sizes** in the final run 48599165960. Journey 7's photo step is skipped because photos are off on Staging, and the recognition check is left to your seed by design. See §3 |
| Visual comparison, 17 baseline screens | All 17 captured and compared. No material deviation open; the remaining differences are listed in §4 for your visual acceptance |
| Your acceptance session | **Next step**, using §2 |

## 2. Your Staging review, step by step

**Where:** https://splitpost-app-git-staging-crevant.vercel.app on a phone and on a desktop browser.

**Who to sign in as:**

| Account | Use it for | How to sign in |
|---|---|---|
| You (the Staging founder) | Control Center: Home recommendations, coverage, feedback, switches | Your own sign-in |
| `@review_fixture_supporter` | Journeys 1 to 10 and 12 (the established member), and the recognition on My Split | The address you set for the Staging secret `STAGING_FIXTURE_MEMBER_EMAIL`; **Forgot password** on the Staging sign-in page |
| `@review_fixture_new` | Journey 11 (the new member) | The same address with `+v13new` before the `@`; **Forgot password** |

You type passwords only on the Staging site, never in chat.

**What to check.** Each row has already passed automatically on Staging (§3). What only you can judge is in the last column.

| # | Do this | You should see | Only you can judge |
|---|---|---|---|
| 1 | Discover › Sports › Football (Soccer) › Back › Back | Back on Discover, scrolled where you were, rows where they were | How the scroll feels on a real phone |
| 2 | Discover › search "foot" › open a creator › Back | The query and results still there | |
| 3 | Profile › open a post › Back | Back on the profile at the same place | |
| 4 | Profile › Settings › My Interests › Back | Back on Settings | |
| 5 | My Interests: remove Football (Soccer); then turn off Suggested posts on Home | The Football suggestion leaves Home; then all suggestions go | |
| 6 | My Interests: pick a Health & wellness topic | Asked once, in plain words, before it is used | Whether the wording reads right |
| 7 | Create: write, pick 3 topics from two categories, Publish | Categories added for you; post published with its 3 topics; no view count under 5 viewers | The composer layout (§4) |
| 8 | Header feedback icon › send an idea › My feedback; try "dark mode" | Tracked, duplicate handled; the recognised item and 50 non-redeemable points on My Split | That recognition reads as not redeemable |
| 9 | My Split › Community Champions › Weekly, Monthly, All-time; turn off Show me | Periods change; Show me off takes effect at once, no reload | Test accounts are never ranked, so the lists stay empty for them |
| 10 | Your own post › tap the eye | "Views on your post" sheet: the number (or "Fewer than 5 viewers so far"), what it means, Open Insights | Whether the explanation reads right |
| 11 | As the new member: Home; follow one suggested creator | Welcome line with "Personalize your feed", empty Clique hint, labelled Picked for you posts with Follow; after a follow, their posts come before suggestions | |
| 12 | As the established member: scroll Home | Unseen Clique first, then followed creators and reposts, at most one labelled suggestion in five, never inside the Clique block | |
| V | Compare the screens with the approved prototype | §4 | Visual acceptance is yours |
| F | Control Center: Home recommendations and coverage panels | Switch state, protection status, coverage, follows by source | Whether the numbers make sense |

When you are done: run `03-staging-v13-review-seed-remove.sql` in the Staging SQL editor and tell Claude, who then removes the review fixture ([staging/README.md](staging/README.md), Undo).

## 3. Automated journey results on hosted Staging

Run by the `staging-acceptance` workflow, suite `ux13`, at 390 px and 1440 px. Each run first runs the SQL acceptance (rolled back) and ends by removing every account it made.

| Journey | Run 48573195017 | Run 48589572299 | Final run 48599165960 |
|---|---|---|---|
| J1 Discover › topic › Back › Back | Pass | Pass | Pass |
| J2 Search › creator › Back | Pass | Pass | Pass |
| J3 Profile › post › Back | Pass | Pass | Pass |
| J4 Settings › My Interests › Back | Pass | Pass | Pass |
| J5 Remove an interest; suggestions off | Pass | Pass | Pass |
| J6 Health & wellness asks first | Pass | Pass | Pass |
| J7 Create with 3 topics | Fail (test script) | Fail (test script) | Pass; photo step skipped (photos off on Staging) |
| J8 Feedback and duplicate | Mobile pass, desktop fail (Home error) | Pass | Pass |
| J9 Community Champions | Pass | Pass | Pass |
| J10 The eye explains the count | Fail (gap in the app) | Pass | Pass |
| J11 New member Home | Fail (test expectation; desktop Home error) | Pass | Pass |
| J12 Established member Home | Pass | Pass | Pass |
| Baseline screens captured | 14 of 17 | 17 of 17 | 17 of 17 |
| Recognition | Skip, by design | Skip, by design | Skip, by design |

In the final run, journey 7 published the post with its three topics (Football (Soccer), Home cooking & recipes, Basketball) and no view count. Its photo step is a **skip**, not a failure, because photos are off on Staging: the photo above the caption is covered by an app test (AC-4.1-2). Every run ended with 0 acceptance accounts left on Staging. The new post does not appear at the top of Home, because Home never shows your own posts (UX-43, your earlier decision). The prototype shows it there, so you may want to look at this during your session.

Recognition is not covered by the automated run: an award records you as its approver, and an automated run never writes an approval you did not give. Your 02 seed made one (50 points, not redeemable), which you can see as the supporter.

## 4. Visual comparison against the approved prototype

All 17 baseline screens (m01 to m10, d01 to d07) were captured on Staging and compared side by side. The side-by-side images are in your private evidence pack.

**Fixed during this acceptance:**
- The cold-start welcome line ends with "Personalize your feed" (m09, d07).
- The desktop rail on every member page starts with the My Interests card (d01, d03, d04, d06).
- The own-post eye opens the "Views on your post" sheet (journey 10).
- The duplicated help sentence on Community Champions was removed (your copy correction).

**Differences that remain, for your visual acceptance.** None blocks a journey.

| Screen | Difference | Why |
|---|---|---|
| Home, mobile and desktop | The Connection Points card sits above the feed | Existing live feature, kept; not in the prototype |
| Desktop rail | Your Clique and Earn more cards below Creators to Discover | Existing live cards, kept |
| Header | Lowercase splitpost wordmark | The live brand mark |
| Full-page screens | The member header shows above Create, My Interests and similar pages | The live app's shell |
| Profile | Camera buttons and "Add profile picture"; a cover camera icon instead of the "Change cover" pill | Existing live profile controls |
| Desktop Creators to Discover | Shows the creator's topic or "New creator", not a follower count | Creator cards carry no follower counts (open item) |
| Composer (m05, d05) | No Add photo or Add video buttons | Photos and videos are off on Staging; they show where media is on |
| Composer (m05, d05) | "What are you sharing?" below the topics, and a character counter | Existing live composer features, kept |
| Cold start (m09, d07) | The welcome line sits in a light panel; the Follow button on a suggestion is filled | Live component styles; same words and order |
| Champions (m07, d06) | Empty lists for test accounts | Test accounts are never ranked, by design |
| All | Staging content (the review creators, Tech with 9 topics, real Staging popular posts) instead of prototype sample content | Staging data |

## 5. Defects found and fixed during Staging acceptance

| Found | What | Fix |
|---|---|---|
| Run 48564506301 | SQL acceptance row 15 refused when every subject already had a sample creator | Retires one inside the rolled-back test, then provisions (PR 279) |
| Run 48573195017 | **J10, a gap in the app:** the eye went straight to Post insights instead of explaining the count | The "Views on your post" sheet (PR 280) |
| Run 48573195017 | Welcome "Personalize your feed" link and the My Interests rail card missing (visual comparison) | Added behind their switches (PR 280) |
| Run 48573195017 | Desktop Home showed "Something went wrong" for two accounts | Did not recur in the next run. The error note now carries the database error code, so if it ever comes back the run names it (PR 280) |
| Runs 48573195017, 48589572299 | J7, J11: test script issues (topic list reopened, cold-start case, tag read too early) | Script corrected; journey 7 also gained an app test of the full Create path (PRs 280, 281) |
| Champions review | Duplicated help sentence | Removed (PR 279) |

## 6. Limits of this acceptance

- Photos and videos are off on Staging, so journey 7's photo step is covered by app tests only.
- Test accounts are never ranked in Community Champions. Ranking content was proven in the isolated Champions evidence run (80 checks, closed).
- Staging content is test data and does not show real engagement numbers.
- None of this is evidence about member Production. Production has its own release conditions (11-PRODUCTION-RELEASE-PLAN.md §6).

## 7. Run record and links

| What | Link |
|---|---|
| Dev branch | `claude/sp-ux-002-v1.3-dev` |
| Pull requests into `staging` | PR 278, 279, 280, 281 |
| SQL acceptance and hosted journeys | staging-acceptance runs 48564506301, 48573195017, 48589572299 and **48599165960 (final: SQL acceptance, hosted browser acceptance and cleanup all green)** |
| Hosted screenshots and side by side comparison | private evidence pack, sent Dec 10 (not in this repository) |
| Champions isolated evidence | private pack (12 screenshots, test output), sent Dec 10 |


## 8. Founder acceptance corrections FA-01 to FA-05 (December 10)

Recorded in the [decision register](00-DECISION-REGISTER.md#founder-acceptance-findings-december-10-2026). Built in PR 282 (FA-01 to FA-04) and PR 284 (FA-05), with hosted check fixes in PR 283. All merged to `staging` with the six required checks green. Full app test suite: 2033 passed.

### 8.1 Hosted results, final run 48632449527 (Staging at 8ae0e751)

| Check | Mobile | Desktop |
|---|---|---|
| FA-01 profile: no owner panel, no Add profile picture, camera icon kept, Posts and Reposts tabs, Saved posts in the owner menu | Pass | Pass |
| FA-02 Discover: all ten Popular Posts previews 236 × 318 px | Pass | Pass |
| FA-03 carousels: scrollbar height 0, page overflow 0 px, keyboard scrolls a row | Pass | Pass |
| FA-04 header: Insights, Help Shape Splitpost, Settings, each 40 px; no Create | Pass | Pass |
| FA-05 / media regression: publish a 3 s video; video above the caption on the post page and on your profile | Pass | Pass |
| FA-05 sweep of full-sized photo and video cards on Home, a topic page and a creator profile | Not covered: none on those screens | Not covered |
| Journeys J1 to J6, J9, J10, J12 | Pass | Pass |
| J7 Create with 3 topics | Pass, photo step not covered | Pass, photo step not covered |
| J8, J11 | Pass | **Fail: Home timed out (57014)**, see 8.3 |
| Baseline screens | 17 of 17 across the two sizes, except d07 (J11 desktop) | |

FA-05 for photos is covered by the app tests (photo above the caption on Home, the post page, Saved, Reposts and your profile), because photo posting on Staging is limited to the founder. Your photo check (8.2, step 7) completes it on Staging.

### 8.2 Your Staging review of the corrections

Sign in at https://splitpost-app-git-staging-crevant.vercel.app as the review supporter (section 2). Check each on a phone and on a computer.

| # | Do this | You should see |
|---|---|---|
| 1 | Look at the header anywhere | Logo and wordmark left; Insights, Help Shape Splitpost and Settings icons right, the same size; no + |
| 2 | Profile | No "Only you can see this" panel, no "Add profile picture" button; camera icons on the picture and cover; Edit profile with a ⋯ beside it |
| 3 | Profile › ⋯ | One item, Saved posts, which opens Saved. Someone else's profile has no ⋯ |
| 4 | Settings, and Discover › Personalize your feed | Both open My Interests |
| 5 | Discover › Popular Posts | Every card the same size, text, photo or video; captions at most two lines; the creator in the same place |
| 6 | Swipe a Discover row; on a computer use the arrows or Tab then arrow keys | It scrolls; no scrollbar; the page never moves sideways |
| 7 | As yourself (the founder): Create › Add photo, a caption, Publish; open the post; then Create › Add video, Publish | Photo or video above the caption, then tags, then the bar, on the post, your profile, Home of a follower and Saved. Delete both afterwards. For the photo, photos must be on (staging/README.md step 6) |
| 8 | Post a photo with no caption | No empty caption gap under the photo |

Then, in the Staging SQL editor: `05-staging-video-check-off.sql` (expected `f`), and, if you turned photos on, the photo off line in staging/README.md step 6.

### 8.3 The Home timeout (monitored risk; resolved on Staging by the compute upgrade, see 8.4)

Your read-only diagnostic (06) found video correctly on and no open transactions or lock waits. In the last three runs the timeouts (57014) appeared only late in a run, on whichever journeys came then, never in the first half. The Home query takes about 85 ms locally and doesn't grow with 3,000 extra posts. One Home load sends about 35 API calls together, almost all from before v1.3. The pattern fits the Staging database running short of capacity under sustained automated load, not a slow query or anything in the FA work. The Supabase database report for the run windows (CPU, connections, top queries) would confirm it. No timeout, safeguard or spending was changed. Related fix in PR 284: a failed read of the switches no longer pins the earlier layouts for the session.

### 8.4 After the Staging compute upgrade, Nano to Micro (December 10, evening)

The founder moved the Staging database from Nano to Micro, at no extra monthly compute cost. Nothing else changed: the same app commit (8ae0e751), the same suite, the same seed and the same sequential mobile then desktop order as the last Nano runs.

**Checks before the runs**

| What | How | Result |
|---|---|---|
| Database connectivity | Photo cleanup schedule check, run 48643589446 (read only, rolled back), and the acceptance runs' own target verification | Connected to kpudeppgokpjhvaqrprn over full TLS verification |
| Scheduled jobs | The same check's before and after fingerprints | All five present, active and unchanged: post-media-drain (every 15 min, synchronous http), loyalty-hold-expiry (hourly at :17), ux13-home-measure, ux13-home-daily-check and ux13-champions-refresh (daily, 05:23 to 05:53 UTC) |
| Feature switches and taxonomy | The ux13 readiness check and the hosted `ready` rows | Every v1.3 switch on; tx-0.3 active (22 interests) |
| Media settings | The hosted composer rows | Video on with the cap set (the founder's SQL 04 still in effect); photos founder-only on Staging, as before |

**Nano baseline against Micro**, timings from the run logs (time from the previous row to this one, so each covers the whole journey, not Home alone):

| | Nano 48613478300 | Nano 48622579624 | Nano 48632449527 | Micro 48643881005 | Micro 48645015610 | Micro 48654284877 (PR 285) |
|---|---|---|---|---|---|---|
| Rows passed / failed | 21 / 9 | 25 / 4 | 28 / 3 | 30 / 1 | **31 / 0** | **31 / 0** |
| Rows ending in a Home timeout (57014) | 4 | 1 | 2 | **0** | **0** | **0** |
| Other waits that ran out (20 s) | 1 | 1 | 0 | 0 | 0 | 0 |
| Mobile pass, start to end | 155 s | 150 s | 104 s | 89 s | 82 s | 88 s |
| Desktop pass, start to end | 252 s | 248 s | 236 s | 85 s | 77 s | 86 s |
| J12 established Home, desktop | 11.5 s (failed) | 7.7 s | 9.7 s | 3.7 s | 3.7 s | 3.2 s |
| J11 new member Home, desktop | 25.0 s (failed) | 27.7 s | 14.6 s (failed) | 5.0 s | 4.5 s | 5.0 s |
| J5 interests and Home, desktop | 65.7 s | 40.7 s (failed) | 25.0 s | 16.2 s | 14.8 s | 17.3 s (during the 21:45 cleanup) |
| J8 feedback, desktop | 18.1 s (failed) | 13.0 s (failed) | 11.6 s (failed) | 3.3 s | 3.2 s | 3.3 s |

On Nano the desktop pass, which always runs second, took 1.6 to 2.3 times as long as mobile and collected nearly all the failures. On Micro both sizes take the same time and nothing times out. That is what the capacity explanation in 8.3 predicted, and it rules out a slow query or anything in the FA work.

The one failure on Micro (run 48643881005, FA on desktop) was the test reading the header the moment the profile appeared. The Help Shape Splitpost icon arrives when its own access read returns, and on the faster database the profile now often wins. The step screenshot a moment later shows all three icons. PR 285 makes the row wait for the icon, test only. The second Micro run passed it unchanged, and the third, on the PR 285 commit (189b3d16), passed every row.

**Founder corrections on Micro:** FA-01 to FA-04 pass at both sizes in all three runs, apart from the one desktop header race above. FA-05 and media: the video is published and shown above the caption on the post page and on your profile, at both sizes, in all three runs. Photo publishing is not covered by the hosted accounts (founder-only on Staging); it stays with the app tests and your step 7 in 8.2.

**Media cleanup overhead.** The cleanup runs every 15 minutes as a synchronous http call from the database, holding one connection for up to 20 seconds. Of the 7 Home timeouts on Nano, only one (18:15:18) fell within a cleanup window; the other six came well away from one, two whole runs had no cleanup in them at all, and they still timed out. So the cleanup added to the load at most once and was not the cause. To measure it on Micro, the third run was started so that its desktop pass straddled the 21:45 cleanup: J12 desktop finished at 21:45:01 in 3.2 s, and J5 desktop ran from 21:45:01 to 21:45:18, entirely inside the cleanup's 20 second window, in 17.3 s against 16.2 s and 14.8 s in the two runs with no cleanup. That is about a second, within normal run-to-run variation, and nothing timed out. On Micro the cleanup's overhead is negligible. (The run logs can't show the cleanup's own start time; it is scheduled every 15 minutes and was active and unchanged in the check that evening.)

**The ~35 calls per Home load.** Measured in the app tests (35 with the older feed fallback; about 33 on Staging, where the Home function exists). About 22 are app-wide reads made once per full page load (switches, profile, policy status, tour, points, media and feedback access). About 11 belong to Home: the feed, the Clique block, unseen creators, relationships, the official feed, the ad slot, and four batched lookups (avatars, photos, post details, view counts). Each of those is one call for the whole page, not one per post, so there is no per-post fan-out. Members moving around inside the app don't repeat the 22; the hosted run does, because it reloads the page at almost every step, which makes it a much heavier load than a member's. On Micro a full Home load with all of them completes in about 3.5 seconds of journey time at either size. No change is proposed before December 14. Combining the app-wide reads is a sensible later optimisation, outside the frozen scope.

Private evidence (not in this repository): before and after pairs for m01, d01, m03, d03, m04, d04, the owner menu and Discover steps, and the published video at both sizes.

## 9. Formal founder acceptance (December 10, 2026)

**The founder formally accepted the Staging build of SP-UX-002 v1.3 — Engagement & Experience Update on December 10, 2026.** All eight founder checks are complete, including photo and video publishing and deletion, and the Staging video deactivation through `05-staging-video-check-off.sql`. FA-01 to FA-05 are accepted.

| Item | Record |
|---|---|
| Accepted build | `origin/staging` at **189b3d16** (PR 285 merge), on Staging Micro |
| Technical acceptance evidence | Hosted run **48654284877**: 31 rows passed, 0 failed, 0 Home timeouts, mobile and desktop (§8.4) |
| Production candidate | Dev branch `claude/sp-ux-002-v1.3-dev`. Its `src` and `supabase` trees are byte identical to 189b3d16 (src 499c2b3e, supabase c6ff2985); it differs only in docs, test harness files and the release records |
| Evidence | Kept privately, outside this repository (`evidence/` in the founder's working copy is git-ignored) |
| Scope | **Frozen.** No features, design changes, refactoring or performance optimisations unless a material release-blocking defect is found |

**Infrastructure closure.** The Staging upgrade from Nano to Micro is complete at no extra monthly compute cost. Evidence: three Micro runs with 0 Home timeouts against 7 across three Nano runs; desktop pass durations down from about 240 s to about 85 s; acceptance passed while the media cleanup was running; the five scheduled jobs unchanged; final acceptance on the PR 285 commit. Home stability is classified as **resolved for Staging acceptance purposes, with ongoing Production monitoring during the pilot.** These results are not proof of Production scalability under concurrent real-user traffic. API consolidation and media cleanup optimisation are deferred until pilot data shows a need.

**Staging restoration and cleanup.** Restoring the temporary media settings and removing the review fixture follow the staging README, step 7, verified by the read-only `07-staging-baseline-check.sql` (expected: video off, photos off, ten v1.3 switches as accepted, five scheduled jobs, no review posts or fixture data left). The award, its reversal and the reviewed item stay as audit history. The result is recorded in the implementation register.

The Production path is in [13-PRODUCTION-AUTHORIZATION-REQUEST.md](13-PRODUCTION-AUTHORIZATION-REQUEST.md).
