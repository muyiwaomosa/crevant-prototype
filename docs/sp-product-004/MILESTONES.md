# SP-PRODUCT-004 v1.1: development milestones

Status: in development (authorized December 13, 2026). Staging only. Last updated December 15, 2026 (after the founder's decisions on the Clique limit, Contact support and My Split by creator). Production deployment, any spending and any change to live economics need separate founder approval.

The founder's scope document and visual references are private and are not in this repository. This plan is written from them in engineering terms only.

Ground rules for every milestone:

- Backend contracts are preserved by default. Any backend addition is written up below first, then built in its own PR with its own migration and switch.
- Reward economics, attribution (including the 50/50 take split), privacy, blocks, mutes and security checks are unchanged. Mentions earn no Connection Points. No dollar balance anywhere.
- Each milestone gets its own Staging review and its own way back: a feature switch where the change is behind one, otherwise a revert of the frontend PR.
- No product discovery is repeated and no approved decision is reopened.

## Consolidated tracker

One view of the whole approved scope: the original v1.1 plan, the approved visual baseline, creator styling and the
later founder instructions. Kept up to date in the same branches as the work (no separate documentation PRs).

**Stages**, in order. Each item shows the furthest it has reached:

- **Local**: built and tested on the development machine only.
- **Pushed**: on a development branch; CI only runs once a PR is opened.
- **CI**: a PR is open and all seven required checks passed.
- **Merged**: in `staging`.
- **Staging**: merged, its migration applied and its Staging check passing. Behind a switch unless stated.
- **Accepted**: the founder accepted it on Staging. Nothing has reached this stage yet.
- **Production**: released to members. Needs separate founder approval. Nothing in SP-PRODUCT-004 is here.

**Branches and merge order.** Each branch reaches Staging through its own PR, in this order, because each switch
migration rewrites `app_features` on top of the one before:

1. `claude/sp004-mentions-comments` (no migration): merged as PR 313
2. `claude/sp004-baseline` (no migration): PR 314, brought up to date with staging after 313
3. `claude/sp004-takes` (20270128100000, check 115): merged as PR 315
4. `claude/sp004-creator-styling` (20270128200000, check 116; already contains 2 and 3)
5. `claude/sp004-take-sequence` (20270128300000, check 117; already contains 2 to 4). Also changes the post-media
   function (clip links), which Staging deploys with the merge.
6. `claude/sp004-camera-cp` (no migration; contains 5): the original Connection Points card and the live camera:
   merged as PR 318.
7. `claude/opening-posts` (no migration): desktop rails follow the header, the real-device checklist, the clip
   moderation proposal and this tracker: merged as PR 319.
8. `claude/opening-posts` again (20270128400000, check 118; 20270128500000, check 119): the clip moderation fix and the
   `live_camera` switch, approved December 15. Also changes the post-media function (`mod-take`), which Staging
   deploys with the merge.

All of 1 to 7 are on Staging, checks 115 to 117 passing, every new switch off until the founder turns it on.

### Phase 1: functional improvements

| Item | Stage | Branch / PR | Switch | Depends on | Open decisions | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- |
| New posts on Home and Profile (1.2, 1.2b) | Staging | PR 310 | `home_own_posts` (on) | | | Own posts and takes appear once, newest first, on every device, surviving refresh; measurement leaves them out (check 111) |
| In-view deletion and removal confirmations (1.1) | Staging | PR 310 | none (revert) | | | Sheet on phones, dialog on desktop, focus and position kept on Cancel, retry on failure |
| Simplified composer (1.3) | Staging | PR 310 | `composer_v2` (on) | | | Same limits and publish calls; topic chip inline; tools above the keyboard (check 112) |
| Profile Posts and Reposts grids (1.5) | Staging | PR 310 | `profile_grid` (on) | | | 3 columns on phones, 2 with large text; Back keeps position; Saved stays private (check 112) |
| Mentions: recording, alerts, suggestions in the simplified composer (1.4a) | Staging | PR 312 | `mentions` (off) | | Backfill, edits, cap ([MENTIONS.md](MENTIONS.md)); proposed defaults in use | One alert per person per item; never self or blocked; at most 10; no points (check 113, local test 940) |
| Mentions: autocomplete in comments, replies, conversations and the older composer (1.4b, 1.4c) | Staging (PR 313; no migration) | `claude/sp004-mentions-comments`, PR 313 | `mentions` | 1.4a | | Same suggestions and rules in every box; email addresses ignored; nothing while off |
| Intermittent Add Your Take availability investigation | Staging (PR 315): confirmed defect fixed (a failed availability read never retried); open risks and missing data written up in [TAKES.md](TAKES.md) | PR 315 | `reactions` | | Staging reports (post, screen, time) if it still happens after the fix | Root cause found and written up; fix behind tests; the button shows whenever the server allows a take |

### Phase 2: visual redesign

All behind `design_v2` (on Staging, off). Approved screens are built from the baseline; the remaining screens need
founder-approved concepts first, which never blocks functional work.

| Item | Stage | Branch / PR | Depends on | Open decisions | Acceptance criteria |
| --- | --- | --- | --- | --- | --- |
| Tokens and first pass (2.1, 2.2) | Staging | PR 312 | | | Every text pair WCAG AA; app unchanged with the switch off (check 114) |
| Three-row cobalt header and scrolling (2.4) | Staging (PR 314); the strip and its folding are removed by founder decision (Dec 14), in the camera and card PR | PR 314, `claude/sp004-camera-cp` | 2.1 | Scrolling approved | Wordmark and all icons; strip folds on scroll down, returns on scroll up; Clique scrolls with the page |
| Connection Points strip and My Clique band | Strip reverted to the original card (founder decision, Dec 14), Pushed; band Staging (PR 312) | `claude/sp004-camera-cp`, PR 312 | 2.4 | Desktop strip width (with desktop concept) | Same figure, Simulated label and sheet; Clique ring and unseen badge |
| Editorial text posts (2.6) | Staging (PR 314) | PR 314 | 2.1 | | Format chosen only by length and first line break; never automatic emphasis |
| Creator styling through Aa (2.7) | Staging (PR 316, check 116 passes on Staging, switch off) | PR 316 | 2.6, take switches migration | | Bold, cobalt, seafoam underline on chosen words; four backgrounds, each AA; left or centre; live preview; invalid styles show plain (check 116, local test 950) |
| Immersive photo posts (2.3) | Staging (first pass), refinements Pushed | PR 312, `claude/sp004-baseline` | 2.1 | | Edge to edge, byline on gradient, menu beside the name |
| Immersive video posts, muted autoplay and sound preference | Built (PR 321, merged; `video_autoplay`, check 120, created off) | PR 321 | 2.3 | | Muted while visible, paused when away; autoplay never opens a reward session (tested); sound preference in Settings |
| Slide-up conversations, desktop conversation panel, comment options | Built: PRs 324 (sheet), 331 (options), 333 (desktop panel) | PRs 324, 331, 333 | 2.3, `conversations` | | Comments open over the post (a right-hand panel from 900px); same threads, mutes and pins; a comment's actions in one options sheet. The concept's "Mute replies to this comment" is not offered: the server has no per comment mute |
| Discover, Create, Profile and other creators' profiles | Create built (PR 322); Clique duration on profiles (PR 325); Discover already matches its concept (tabs, the "never from likes, views or points" line, a reason on each post), restyled by the tokens | PRs 322, 325 | 2.1 | | As approved concepts |
| My Split, Connection Points and My Clique screens | Points by creator built (PR 330); Clique duration (PR 325); the rest restyled by the tokens. Clique size: see "My Clique limit" below | PRs 325, 330 | 2.1 | Clique limit (below) | Points only, "Simulation only, no cash value"; no earning limit shown as a ceiling; per creator figures are sums of recorded points |
| Authentication, onboarding and welcome tour | Sign-in built (PR 322); onboarding interests step and tour card refreshed (PR 334) | PRs 322, 334 | 2.1 | | Same sign-in, registration restrictions and tour stops; tour words unchanged ("Exit tour") |
| Notifications, Settings and Help | Built: Notifications grouped Today and Earlier (PR 328); Settings Theme (PR 327); Help "Still stuck?" to the feedback inbox (PR 329) | PRs 327, 328, 329 | 2.1 | | Contact support uses the existing monitored feedback inbox; no response time promised |
| Desktop, tablet and dark mode | Built: desktop rail "Creators for you" (PR 323); tablet rail 700 to 899px (PR 332); dark mode (PR 327) | PRs 323, 327, 332 | 2.1 | | As approved concepts; dark pairs AA (tested) |

### Phase 3: camera and reactions

| Item | Stage | Branch / PR | Switch | Depends on | Open decisions | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- |
| Redesigned Add Your Take screen (3.1) | Staging (PR 315, check 115 passes on Staging, switches off) | PR 315 | `take_v2` | | | Original playable and credited on top, "Your take" section, Publish take; the original's video counts no completion (tested) |
| Direct camera and microphone access (3.2) | Staging (PR 315, check 115 passes on Staging, switches off) | PR 315 | `take_capture` | 3.1 | | Clear message when refused or no camera; file picker always left; camera released on stop, cancel or leaving |
| Photo and video capture (3.2) | Staging (PR 315, check 115 passes on Staging, switches off) | PR 315 | `take_capture` | | | Recordings pass the existing type, size and length checks unchanged; stops at the length limit |
| Live picture in picture reactions (3.2, 3.3) | Staging (PRs 315 and 317, check 117 passes on Staging, switches off) | PRs 315, 317 | `take_capture`, `take_sequencing` | | D1 approved (separate recording, original by reference) | Original plays in a corner while recording; viewers see the member's clip over the original; never copied in |
| The five reaction modes: before, after, before and after, picture in picture, pause and comment (3.3) | Staging (PRs 315 and 317, check 117 passes on Staging, switches off) | PRs 315, 317 | `take_sequencing` | 3.1, video posts on for clips | D1 to D4 approved | Up to 10 pieces; clips total 5 minutes; text pieces allowed; the creator's take setting applies; an intro never needs the original played first; plays as one video |
| Interactive pause, comment and resume (3.3) | Staging (PRs 315 and 317, check 117 passes on Staging, switches off) | PRs 315, 317 | `take_sequencing` | | | Original freezes at each chosen moment, the comment plays over it, it resumes from the same moment; pauses a second apart, inside the original |
| Preview, retake and publishing | Staging (PRs 315 and 317, check 117 passes on Staging, switches off) | PRs 315, 317 | `take_capture`, `take_sequencing` | 3.2 | | Preview before publishing; one-tap retake; nothing published twice on retry; clips already uploaded are reused |

### Phase 4: testing and release

| Item | Stage | Notes |
| --- | --- | --- |
| Automated regression testing | Ongoing | Full unit suite green on every branch after each was brought up to date with staging (2267 baseline, 2284 takes, 2304 styling, 2323 sequence); local SQL tests 940, 950 and 960; rollback tests for every migration. Seven required CI checks run on each PR |
| CI rewards journey race (Dec 15) | Fixed in PR 326 | **Confirmed test defect.** The journey read the points ledger as soon as Save showed "Saved", before the server confirmed, so a slow runner counted 8 instead of 10. It now waits for the confirmed save; expected totals unchanged. Not a rewards defect |
| PRs 322 and 327 not mergeable (Dec 15) | Fixed | **Confirmed cause.** 322 was built on PR 321's commits before 321 was squash-merged, so both carried the same changes; 327 and 321 both edited Settings. Each branch had staging merged in (no force push), only the conflicting hunks resolved (both Settings sections kept), full suite green |
| Merging into staging one PR at a time (Dec 15) | In progress | The staging rule requires each PR to be up to date with staging before it merges, so PRs 322 to 334 merge in sequence: brought up to date, all required checks on the new head, then merged. Runs on superseded heads were cancelled to free runners; every PR is checked again on its final head. Nothing is skipped |
| Staging deployment and database verification | Done for PRs 310, 312, 314, 315, 316 and 317 (checks 111 to 117 pass on Staging) | The camera and card PR has no migration |
| Header jitter on Home (founder report, Dec 14; high priority before visual acceptance) | Fixed in the styling PR (116), then superseded: the strip itself is removed (row below) | **Confirmed defect, fixed.** The points strip folded by changing the header's height, which moved the feed and the scroll position, which unfolded it again. Now it slides over a fixed space and needs a deliberate scroll. Hook tests (old loop and bottom bounce), an app test, and a Chromium check on phone, tablet and desktop: old code 56 toggles in 3 s near the bottom, new code none. Real phones still to check with the rest of real-device testing |
| Connection Points back to the original card (founder decision, Dec 14) | Pushed on `claude/sp004-camera-cp` | Strip and folding removed from the header; the original card (balance or score, Simulated disclosure, progress, today, sheet) sits right below My Clique. Only this component reverts: cobalt header, Clique rings, icons, editorial posts and immersive media stay. App test covers placement, the empty header and the sheet |
| Live camera across Create Post and Add Your Take (founder decision, Dec 14) | Pushed on `claude/sp004-camera-cp` | **Confirmed defect fixed:** Camera was a file input with a camera hint, which some devices open as the photo library. Now Camera always opens the live viewfinder (rear first for a post, front first for a take, switchable where the device has both) with Photo and Video modes, sound, a timer to the 5:00 limit, then Retake or Use. Library alone opens existing media; the camera never falls back to it. Plain explanations for a refused camera, a refused microphone, no camera, a camera in use, an insecure page and a browser that can't record. Files go through the same checks, limits and upload; sequencing reuses the same camera. 13 camera tests and an app test. **Acceptance needs real iPhone (Safari) and Android (Chrome) checks** |
| Real-device testing | **Founder running it** from [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md) | Needs real phones (iPhone Safari, Android Chrome): live camera in Create Post and Add Your Take (both cameras, both modes, permissions refused and allowed, retake), sequence recording and playback, and the Home header. Until then, insufficient evidence, not passed |
| Visual acceptance against approved concepts | Concepts for the remaining screens in preparation (private design page) | Remaining screens wait for concepts |
| Founder acceptance | Not started | Per item, on Staging, switch by switch |
| Production readiness and deployment | Not started | Needs founder approval; every SP-PRODUCT-004 migration is held from member Production |

### Scope status against the whole of v1.1 (updated December 15, after the founder's approvals)

Everything in the v1.1 scope and the later approvals. Nothing has been dropped. "Insufficient data" means the evidence
does not exist yet; it is never counted as passed.

**Development**

| Area | Item | Status |
| --- | --- | --- |
| Phase 1 | In-view confirmations (1.1) | Staging, awaiting acceptance |
| Phase 1 | New posts on Home and Profile, across devices (1.2, 1.2b; `home_own_posts`) | Staging, awaiting acceptance |
| Phase 1 | Simplified composer (1.3; `composer_v2`) | Staging, awaiting acceptance |
| Phase 1 | Mentions with suggestions, recorded mentions in Notifications (1.4; `mentions`) | Staging, awaiting acceptance |
| Phase 1 | Profile grid (1.5; `profile_grid`) | Staging, awaiting acceptance |
| Phase 2 | Tokens, first pass, editorial text posts, immersive photo posts (2.1, 2.2, 2.3 part, 2.6; `design_v2`) | Staging, awaiting acceptance |
| Phase 2 | Creator styling through Aa (2.7; `creator_styling`) | Staging, awaiting acceptance |
| Phase 2 | My Clique band; original Connection Points card below it (2.4, founder decision) | Staging, awaiting acceptance |
| Phase 3 | Stronger take screen (3.1; `take_v2`) | Staging, awaiting acceptance |
| Phase 3 | Camera capture with live picture in picture (3.2; `take_capture`) | Staging, awaiting acceptance |
| Phase 3 | Sequenced takes in all five modes (3.3; `take_sequencing`) | Staging, awaiting acceptance |
| Dec 14 | Header jitter removed; live camera on Create Post and Add Your Take | Staging, awaiting acceptance |
| Dec 15 | Desktop rails follow the header (PR 319) | Staging, awaiting acceptance |
| Dec 15 | Clip moderation fix (20270128400000, check 118; PR 320) | Staging, check 118 passing |
| Dec 15 | `live_camera` rollback switch, created on (20270128500000, check 119; PR 320) | Staging, check 119 passing, on |
| Dec 15 | Product decisions recorded ([PRODUCT-DECISIONS.md](PRODUCT-DECISIONS.md)) | Done |
| Dec 15 | Camera and takes Help guides ([HELP-DRAFTS.md](HELP-DRAFTS.md)) | Drafted; finalize after device testing |
| Remaining screens | Muted autoplay when visible, pause when scrolled away (decision 1; `video_autoplay`, 20270128600000, check 120, created off) | Built behind its switch; autoplay never opens a session, so it never creates Connection Points (tested, and the test fails if that guard is removed) |
| Remaining screens | Sound preference in Settings, muted by default (decision 5) | Built with `video_autoplay` (this device only) |
| Remaining screens | Slide-up conversations | Built: the sheet (PR 324), the comment options sheet (PR 331) and the desktop right-hand panel (PR 333), all with `design_v2` and `conversations` on. Per comment "Mute replies" left out (no server support) |
| Remaining screens | Discover; Create straight to the simplified composer (decision 2) | Create approved with corrections (Dec 15) and built: Add a topic under the text, the approved wording, compact labels on small screens. Discover: today's Discover already has the concept's tabs, explanation line and per-post reasons; nothing further to build |
| Remaining screens | Other creators' profiles; Clique membership duration in member details (decision 4) | Duration built (PR 325): "In your Clique since March" or "Added this week" under the @username, only to the member, from the existing date. The concept's Posts, Reposts and About tabs match today's profile already |
| Remaining screens | My Split, Connection Points and My Clique screens | My Clique: the same duration wording (PR 325). My Split: points by creator with a total and each creator's entries (PR 330, approved Dec 15), from recorded points only; the relationship level shows only where the server has one (the pilot preview's, while it is on). **Not built: a Clique size cap**; see "My Clique limit" |
| Remaining screens | Sign-in with "Don't just post. Get your split." (decision 3) | Approved (Dec 15) and built |
| Remaining screens | Onboarding, welcome tour | Built (PR 334): the interests step's new heading and full-width Continue; the tour card's progress segments, lighter card and Exit tour in the footer. The tour's words and stops unchanged |
| Remaining screens | Notifications, Settings, Help | Notifications grouped into Today and Earlier with pictures (PR 328). Settings: Appearance, Theme (PR 327). Help: "Still stuck?" sends members to the existing feedback form, read in the founder's feedback inbox (PR 329, approved Dec 15); no staffing or response time is promised |
| Remaining screens | Tablet; desktop in three columns with creator suggestions (decision 6) | Desktop rail: "Creators for you" (PR 323), from Discover's list and order, no new ranking. Tablet: a narrow icon rail from 700 to 899px in place of the floating bar (PR 332), checked locally at 834px against the concept |
| Remaining screens | Dark mode following the system, with manual override (decision 8; AA contrast) | Built (PR 327): follows the device by default, Light or Dark in Settings, kept on this device; every text pair tested for AA. One concept pair (muted text on the cobalt card, 4.1:1) was lifted to pass |

**Acceptance (all still to do; currently insufficient data)**

| Requirement | Who | Status |
| --- | --- | --- |
| Real-device testing on iPhone and Android ([DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md)) | Founder | In progress with the founder; no results recorded yet |
| Turning on `take_v2`, `take_capture`, `take_sequencing`, `creator_styling` (with what each needs) on Staging | Founder | Not confirmed yet |
| Acceptance of each switch on Staging | Founder | None accepted yet |
| Concept review of the remaining screens ([private concepts page](https://claude.ai/artifact/X2TPerCMKD3Tcx1gWDKeav)) | Founder | All approved Dec 15. Home is a hybrid (original Clique strip and Connection Points card with the upgraded design), Sign-in approved, Create approved with corrections; all three built |
| Autoplay never creates Connection Points by scrolling past (decision 1) | App tests, then founder on devices | App tests pass; device check not yet done |
| Help guides confirmed against devices | Founder, then finalize | Waiting on device testing |
| Production release plan and approval | Founder | Not started; nothing in SP-PRODUCT-004 is in Production |

**Awaiting founder decision**

- My Clique limit: findings and options below. Nothing changed; no relationship removed.
- Mentions: backfill, edits, cap (proposed defaults in use).
- Production: nothing in SP-PRODUCT-004 ships without separate approval.

**Potential risks (not defects)**

- A clip-heavy take uses the existing video limits (15 video uploads and 5 video posts a day), so a member can publish
  about one full ten-clip take a day.
- Sharing a comment as a take stays a quick take (no sequence).
- Muted autoplay will raise video delivery (signed links and bytes) once built; the founder's video delivery estimate
  already counts every link, so the cost is visible before any decision to widen it.

**Switches and what each needs on Staging** (set by the founder in Control, Operational switches)

| Switch | Needs on as well | Notes |
| --- | --- | --- |
| `take_v2` | `reactions` | The take screen itself |
| `take_capture` | `reactions`, `live_camera`; photos open for photo takes; `video_posts` (video storage cap set) for video takes | Recording on the take screen |
| `take_sequencing` | `reactions`, `video_posts`, `video_playback` | Publishing refuses without it; clip links need `video_playback`; recording clips also needs `live_camera` (files and text work without it) |
| `creator_styling` | `design_v2`, `composer_v2` | The Aa panel lives in the simplified composer; styles show only with `design_v2` |
| `live_camera` | `composer_v2` for Create Post; photos open, `video_posts` for video | Created on. Off: no Camera button or recording anywhere; Library stays |
| `video_autoplay` | `video_posts`, `video_playback` | Created off. Raises video delivery once on; the delivery estimate shows it |

### My Clique limit (investigation, December 15)

The founder asked why My Clique has no limit when it was meant to hold at most 25. What the repository shows:

1. **Original rule.** My Clique started at 10 (SOCIAL-CORE.md) and was raised to 25 by migration 20261120000000,
   enforced in the database by `social.clique_members_guard` (`clique_full`).
2. **Removed on purpose.** The SP-TA-001 founder response (November 24) listed the 25 cap among conflicts to retire
   (traceability CON-D03 "No fixed clique membership limit", coverage CON-02 "Remove cap"). Migration
   20261201000000 ("Unlimited Clique (CON-02)") dropped the cap; the guard keeps the follow requirement and the rate
   limit. The interim policies say "My Clique has no limit"; the draft Terms of Use carry a review note about it.
3. **A separate 25 still exists, for earning.** The Clique loyalty engine (20270110000000, 20270113000000) counts at
   most 25 creators toward points at a time ("the first 25 you added and still have"; `max_earning_creators`). That is
   an earning limit, not a membership cap.
4. **Existing memberships on Staging: insufficient data.** No read-only count has been run, so how many members have
   more than 25 is not known.

Options for the founder (none built): (a) bring back a 25 membership cap for new additions only, keeping every
existing relationship, with a database guard, a clear message at the limit and a policy update; or (b) keep
membership unlimited and make the 25 earning limit plain where members add people. Either way no relationship is
removed. A read-only Staging count should come first.

### Critical path

1. Merge the clip moderation fix and `live_camera` to Staging (checks 118 and 119).
2. Founder turns the four switches on (with what they need) on Staging and runs the device checklist.
3. Founder reviews the concepts for the remaining screens; build approved screens in milestone order, each behind
   `design_v2`, each through its own PR and Staging check, starting with video autoplay (with its reward tests).
4. Finalize the Help guides from the device results.
5. Founder acceptance switch by switch; Production approval.

## Phase 1: core experience

| # | Milestone | Switch / rollback | Backend | State |
|---|---|---|---|---|
| 1.1 | In-view confirmations: delete post, comment and reply, remove from Clique, remove repost, discard draft. Sheet on phones, centred dialog on desktop, focus and position kept on Cancel, retry on failure | Frontend revert | None | PR 310 |
| 1.2 | New posts on Home and Profile straight after publishing, once, by publication time, surviving a refresh; "View your take in Home" after a take | Frontend revert | None | PR 310 |
| 1.2b | Founder correction: own posts and takes in Home on every device and session, whatever their age; no 24 hour or 10 post limit | `home_own_posts`, off by default | B2, built ([HOME-OWN-POSTS.md](HOME-OWN-POSTS.md)) | PR 310 |
| 1.3 | Simplified composer: opens on "What's on your mind?", identity, Camera, Library, @, Publish kept above the keyboard, compact topic chip that expands inline when a topic is needed, same media limits, takes in the same composer with the credited original | `composer_v2`, off by default (20270127800000) | None | Staging (PR 310); Camera opens the live camera (PR 318) |
| 1.4 | @mentions in posts, comments and replies: suggestions near the cursor, keyboard and touch, connections first, email addresses left alone, one alert per person per item in the Activity Centre, no self alerts | New switch `mentions`, off by default | B1 ([MENTIONS.md](MENTIONS.md)) | Built (20270127900000, held from member Production): recording, Notifications behind the switch, suggestions in every place a member writes: both composers, comments, replies and conversations (branch `claude/sp004-mentions-comments`) |
| 1.5 | Profile Posts and Reposts as a grid: 3 columns on phones, 2 with large text, more on wide screens; photo, video poster with duration, text excerpt, take and repost marks; Back keeps the grid position; Saved stays private | `profile_grid`, off by default (20270127800000) | None (the existing lists carry what a tile needs) | Staging (PR 310) |

## Phase 2: visual redesign

The founder approved the original visual references for implementation (Dec 13): Phase 2 proceeds without a further approval gate. Screenshots go with each completed milestone and are kept outside this repository.

| # | Milestone | Switch / rollback | State |
|---|---|---|---|
| 2.1 | Design tokens: cobalt for identity, seafoam for relationships, white for reading; type, spacing, elevation; light and dark | `design_v2`, off by default (20270128000000) | Built: light tokens behind `data-design="v2"` (src/app/designV2.css), contrast checked; dark tokens come with 2.5 |
| 2.2 | Home, Discover, Profile, My Split, My Clique in the new system | `design_v2` | Built (first pass): Your Clique continues the cobalt band with seafoam rings, borderless soft cards, bold headings, a round cobalt Create action, the profile cover in the new cobalts; Discover, My Split and My Clique take the tokens. Profile grid text tiles now show as tiles (with the switch off too) |
| 2.3 | Immersive content and slide-up conversations | `design_v2` | Photos on Staging (PRs 312, 314): edge to edge, byline and caption on a dark gradient, actions below. Video posts and slide-up conversations wait for concepts |
| 2.4 | Connection Points reachable from Home | `design_v2` | **Reverted by founder decision (Dec 14) to the original standalone card below My Clique; the header strip is gone.** History: built, then revised to the approved baseline (VISUAL-BASELINE.md): a three-row Home header (wordmark and all three icons; the Connection Points strip, which folds away while scrolling down; My Clique). First pass was a pill in the cobalt header (the same figure, name, Simulated label and sheet; a pause still shows on the pill). Home's header shows the wordmark, the pill and the bell on phones; Insights and Settings stay in the header of every other screen. My Clique follows as a cobalt band with large seafoam-ringed pictures and Edit |
| 2.5 | Remaining screens, tablet and desktop rail, dark mode | `design_v2` | Concepts in preparation for founder approval; desktop rails fixed to follow the header (`claude/opening-posts`) |
| 2.6 | Editorial text posts, automatic formatting | `design_v2` | Built: statement, headline and reading treatments decided only by length and the first line break (`src/app/textPostFormat.ts`); no automatic word emphasis |
| 2.7 | Creator styling (Aa in the composer: emphasis, four backgrounds, alignment, live preview) | its own switch | Staging (PR 316, check 116) |

My Split keeps the approved corrections: points only, "Simulation only • No cash value", and the creator earning limit is not shown as a membership ceiling.

## Phase 3: enhanced Add Your Take

| # | Milestone | Switch / rollback | Backend |
|---|---|---|---|
| 3.1 | Stronger reaction screen: credited original playable above "Your take", distinct Publish take. **Built** on branch `claude/sp004-takes` (switch 20270128100000, check 115); the original's video plays there without counting towards a qualified completion | `take_v2` | None |
| 3.2 | Direct camera and microphone, photo and video recording, live picture in picture preview. **Built** on branch `claude/sp004-takes`: recordings go through the existing upload checks; the original plays in a corner and is never copied in; camera released on stop or cancel. Real device checks on Staging still needed (insufficient evidence until then) | `take_capture` | No table (see TAKES.md) |
| 3.3 | Before, after, both, alongside and interactive commentary; independent recording and original playback; repeated pause, comment, resume | `take_sequencing` | B3 below |

Phase 3 schema changes get a separate written review before they are built, as the scope requires. That review is [TAKES.md](TAKES.md): 3.1 and 3.2 need only switches; 3.3 waits for founder decisions D1 to D4.

## Backend additions to document before building

- **B1 Mentions.** Written up in [MENTIONS.md](MENTIONS.md): a mentions table keyed by stable member ids, recorded by triggers on posts and comments whenever the existing publish, comment and edit calls write text (no new arguments, no publish function replaced), checked at write and again at read, one alert per member per item, never to the author, no points, no backfill proposed. Three small decisions are listed there for the founder; the build follows the proposed defaults until then.
- **B2 Own posts on Home across devices.** Approved and built (founder correction, Dec 13): Home's list holds the member's own original posts and takes behind `home_own_posts`. See [HOME-OWN-POSTS.md](HOME-OWN-POSTS.md).
- **B3 Take capture and sequencing.** Recorded commentary segments and their timing against the original. Needs its own migration, storage rules within existing media limits, and the reaction attribution left as it is.

## Genuine blockers

None. The remaining screens wait on concept approval, which is a decision, not a blocker.

Known limits, stated plainly:

- Camera and microphone behaviour (Phase 3) can't be fully proven in CI's headless browser. Real device checks on Staging will be needed; until then that evidence is insufficient, not passed.
- Production release of any milestone needs founder approval.
