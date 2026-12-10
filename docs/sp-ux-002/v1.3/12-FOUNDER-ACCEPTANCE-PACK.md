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

